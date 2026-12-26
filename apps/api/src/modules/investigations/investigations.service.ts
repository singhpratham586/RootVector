import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { pageOf, type PageQuery, windowFor } from '../../common/pagination';
import { AppConfig } from '../../config/environment';
import { DatabaseService } from '../../database/database.service';
import type { Investigation, Prisma } from '../../generated/prisma/client';
import { requireIncident } from '../incidents/require-incident';
import { selectContext } from './context';
import { groundResponse } from './grounding';
import { safeReport } from './guard';
import { InvestigationProvider, ProviderFailure } from './provider';

const reportSchema = z.object({
  evidenceIds: z.array(z.uuid()).max(200),
  matches: z
    .array(
      z.object({
        rule: z.string(),
        reason: z.string(),
        evidenceIds: z.array(z.uuid()).length(2),
      }),
    )
    .max(5),
  truncated: z.boolean(),
});
const noReport = () =>
  new ConflictException({
    code: 'CORRELATION_REQUIRED',
    message: 'A complete, valid correlation report is required',
  });

type Outcome =
  | { status: 'FAILED'; failureCode: string }
  | {
      status: 'COMPLETED' | 'INSUFFICIENT_EVIDENCE';
      result: NonNullable<ReturnType<typeof groundResponse>>;
    };

function audit(
  incidentId: string,
  investigation: Investigation,
  requested = false,
): Prisma.AuditLogCreateInput {
  return {
    incident: { connect: { id: incidentId } },
    action: requested ? 'INVESTIGATION_REQUESTED' : 'INVESTIGATION_' + investigation.status,
    actorType: requested ? 'USER' : 'SYSTEM',
    metadata: {
      investigationId: investigation.id,
      correlationRunId: investigation.correlationRunId,
      correlationId: investigation.correlationId,
      ...(requested ? {} : { failureCode: investigation.failureCode }),
    },
  };
}

@Injectable()
export class InvestigationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfig,
    private readonly provider: InvestigationProvider,
  ) {}

  async preview(incidentId: string, correlationRunId: string) {
    const run = await this.db.correlationRun.findFirst({
      where: { id: correlationRunId, incidentId },
      select: { status: true, report: true, incident: { select: { detectedAt: true } } },
    });
    if (!run)
      throw new NotFoundException({ code: 'RUN_NOT_FOUND', message: 'Correlation run not found' });
    const report = reportSchema.safeParse(run.report);
    if (run.status !== 'COMPLETED' || !report.success) throw noReport();
    const { evidenceIds, matches, truncated } = report.data;
    // Resolve the original snapshot, never today's unrestricted incident feed.
    const signals = await this.db.evidence.findMany({
      where: { incidentId, id: { in: evidenceIds } },
      select: { id: true, observedAt: true, type: true, metadata: true },
    });
    if (signals.length !== evidenceIds.length) throw noReport();
    const context = { ...selectContext(signals, run.incident.detectedAt, matches), truncated };
    const { GEMINI_ENABLED: providerEnabled, GEMINI_MODEL: model } = this.config.values;
    return { model, providerEnabled, eligible: context.observations.length >= 2, context };
  }

  async investigate(incidentId: string, correlationRunId: string, correlationId: string) {
    const existing = await this.db.investigation.findFirst({
      where: { correlationRunId, correlationRun: { incidentId } },
    });
    if (existing) return this.replay(incidentId, existing);

    const { context, model, providerEnabled, eligible } = await this.preview(
      incidentId,
      correlationRunId,
    );
    const key = this.config.values.GEMINI_API_KEY;
    if (eligible && (!providerEnabled || !key)) {
      throw new ServiceUnavailableException({
        code: 'INVESTIGATION_DISABLED',
        message: 'Gemini investigations are disabled',
      });
    }

    // Claim before contacting the provider. Hold no DB transaction during network I/O.
    const claim = await this.db.$transaction(async (tx) => {
      const [created] = await tx.investigation.createManyAndReturn({
        data: [
          {
            correlationRunId,
            correlationId,
            context,
            ...(eligible
              ? { model }
              : {
                  status: 'INSUFFICIENT_EVIDENCE' as const,
                  finishedAt: new Date(),
                  result: {
                    hypotheses: [],
                    missingEvidence: [
                      'Provide at least two supported structured observations within the incident window.',
                    ],
                  },
                }),
          },
        ],
        skipDuplicates: true,
      });
      if (!created) return;
      await tx.auditLog.create({ data: audit(incidentId, created, true) });
      if (!eligible) await tx.auditLog.create({ data: audit(incidentId, created) });
      return created;
    });
    if (!claim) {
      const winner = await this.db.investigation.findUniqueOrThrow({ where: { correlationRunId } });
      return this.replay(incidentId, winner);
    }
    if (!eligible) return { created: true, record: claim };

    let outcome: Outcome;
    try {
      const raw = await this.provider.generate(key!, model, {
        observations: context.observations,
        matches: context.matches,
      });
      const result = groundResponse(raw, context);
      if (!result) throw new ProviderFailure('INVALID_RESPONSE');
      if (!safeReport(result)) throw new ProviderFailure('UNSAFE_OUTPUT');
      outcome = {
        status: result.hypotheses.length ? 'COMPLETED' : 'INSUFFICIENT_EVIDENCE',
        result,
      };
    } catch (error) {
      outcome = {
        status: 'FAILED',
        failureCode: error instanceof ProviderFailure ? error.code : 'PROVIDER_UNAVAILABLE',
      };
    }
    return { created: true, record: await this.finish(incidentId, claim.id, outcome) };
  }

  private async replay(incidentId: string, previous: Investigation) {
    // A crashed process may have spent quota. A repeated request can close the
    // stale claim, but it must never submit a second inference for this report.
    const abandoned =
      previous.status === 'RUNNING' && Date.now() - previous.createdAt.getTime() > 60_000;
    const record = abandoned
      ? await this.finish(incidentId, previous.id, { status: 'FAILED', failureCode: 'INTERRUPTED' })
      : previous;
    return { created: false, record };
  }

  private finish(incidentId: string, id: string, outcome: Outcome) {
    return this.db.$transaction(async (tx) => {
      const [updated] = await tx.investigation.updateManyAndReturn({
        where: { id, status: 'RUNNING' },
        data: { ...outcome, finishedAt: new Date() },
      });
      if (!updated) return tx.investigation.findUniqueOrThrow({ where: { id } });
      await tx.auditLog.create({ data: audit(incidentId, updated) });
      return updated;
    });
  }

  async get(incidentId: string, id: string) {
    const record = await this.db.investigation.findFirst({
      where: { id, correlationRun: { incidentId } },
    });
    if (!record)
      throw new NotFoundException({
        code: 'INVESTIGATION_NOT_FOUND',
        message: 'Investigation not found',
      });
    return record;
  }

  list(incidentId: string, query: PageQuery) {
    return this.db.$transaction(
      async (tx) => {
        await requireIncident(tx, incidentId);
        const where = { correlationRun: { incidentId } };
        const items = await tx.investigation.findMany({
          where,
          ...windowFor(query),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          omit: { context: true, result: true },
        });
        return pageOf(query, items, await tx.investigation.count({ where }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
