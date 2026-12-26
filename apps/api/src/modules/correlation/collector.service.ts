import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/environment';
import { DatabaseService } from '../../database/database.service';
import type { Incident, Prisma } from '../../generated/prisma/client';
import { correlate, windowMs } from './rules';

const maxDeliveries = 50;
const maxSignals = 200;

@Injectable()
export class CollectorService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfig,
  ) {}

  async process(id: string) {
    return this.db.$transaction(
      async (tx) => {
        // A redelivery may arrive after the previous worker committed but lost
        // its Redis lock. Only the transaction holding this row can finish it.
        await tx.$queryRaw`SELECT id FROM "CorrelationRun" WHERE id = ${id}::uuid FOR UPDATE`;
        const run = await tx.correlationRun.findUnique({
          where: { id },
          include: { incident: true },
        });
        if (!run || run.status !== 'PENDING') return;
        const { incident, incidentId, correlationId } = run;
        const report = await this.collect(tx, incident);
        await tx.correlationRun.update({
          where: { id },
          data: { status: 'COMPLETED', finishedAt: new Date(), report },
        });
        await tx.auditLog.create({
          data: {
            action: 'CORRELATION_COMPLETED',
            incidentId,
            actorType: 'SYSTEM',
            metadata: {
              runId: id,
              correlationId,
              matchedRules: report.matches.map((match) => match.rule),
              collectedCount: report.collectedCount,
              truncated: report.truncated,
            },
          },
        });
        return {
          incidentId,
          correlationId,
          matched: report.matches.length,
          collected: report.collectedCount,
        };
      },
      { timeout: 10000 },
    );
  }

  async fail(id: string) {
    return this.db.$transaction(async (tx) => {
      const [failed] = await tx.correlationRun.updateManyAndReturn({
        where: { id, status: 'PENDING' },
        data: { status: 'FAILED', finishedAt: new Date() },
        select: { incidentId: true, correlationId: true },
      });
      if (!failed) return;
      await tx.auditLog.create({
        data: {
          action: 'CORRELATION_FAILED',
          incidentId: failed.incidentId,
          actorType: 'SYSTEM',
          metadata: { runId: id, correlationId: failed.correlationId },
        },
      });
      return failed;
    });
  }

  private async collect(tx: Prisma.TransactionClient, incident: Incident) {
    const { id: incidentId, projectId, detectedAt } = incident;
    const {
      GITLAB_LOCAL_PROJECT_ID: local,
      GITLAB_PROJECT_ID: remote,
      GITLAB_BASE_URL: origin,
    } = this.config.values;
    const binding =
      incident.source !== 'SIMULATOR' && local === projectId && remote
        ? { projectId, gitlabProjectId: remote, gitlabOrigin: origin }
        : undefined;
    const range = {
      gte: new Date(detectedAt.getTime() - windowMs),
      lte: new Date(detectedAt.getTime() + windowMs),
    };
    // Receipt is a stable observation time. GitLab can deliver a change late.
    const events = binding
      ? await tx.gitLabEvent.findMany({
          where: { ...binding, receivedAt: range, status: 'failed' },
          orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
          take: maxDeliveries + 1,
          select: {
            id: true,
            pipelineId: true,
            jobId: true,
            sha: true,
            status: true,
            receivedAt: true,
          },
        })
      : [];
    const added = events.length
      ? await tx.evidence.createManyAndReturn({
          data: events.slice(0, maxDeliveries).map((event) => {
            const pipelineId = String(event.pipelineId);
            const jobId = event.jobId?.toString() ?? null;
            return {
              incidentId,
              gitLabEventId: event.id,
              type: 'PIPELINE' as const,
              source: 'gitlab',
              title: jobId ? 'Failed GitLab job' : 'Failed GitLab pipeline',
              content: jobId
                ? 'Job ' + jobId + ' failed in pipeline ' + pipelineId + '.'
                : 'Pipeline ' + pipelineId + ' failed.',
              externalReference: event.id,
              observedAt: event.receivedAt,
              metadata: { pipelineId, jobId, sha: event.sha, status: event.status },
            };
          }),
          skipDuplicates: true,
          select: { id: true, gitLabEventId: true },
        })
      : [];
    if (added.length)
      await tx.auditLog.createMany({
        data: added.map((item) => ({
          incidentId,
          actorType: 'SYSTEM' as const,
          action: 'EVIDENCE_ADDED',
          metadata: { evidenceId: item.id, gitLabEventId: item.gitLabEventId },
        })),
      });

    // Preserve old evidence after rebinding a project, but never join those
    // imported signals to another repository's pipeline IDs.
    const observations = await tx.evidence.findMany({
      where: {
        incidentId,
        observedAt: range,
        OR: [{ gitLabEventId: null }, ...(binding ? [{ gitLabEvent: { is: binding } }] : [])],
      },
      orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
      take: maxSignals + 1,
      select: { id: true, type: true, observedAt: true, metadata: true },
    });
    const signals = observations.slice(0, maxSignals);
    return {
      evidenceIds: signals.map((item) => item.id),
      collectedCount: added.length,
      truncated: events.length > maxDeliveries || observations.length > maxSignals,
      matches: correlate(signals, detectedAt),
    };
  }
}
