import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { type PageQuery, pageOf, windowFor } from '../../common/pagination';
import { DatabaseService } from '../../database/database.service';
import { requireIncident } from '../incidents/require-incident';
import { safeAdvice } from '../investigations/guard';
import type { ProposeRecommendation, ReviewRecommendation } from './recommendations.controller';

const snapshot = z.object({ evidenceIds: z.array(z.uuid()).max(200) });

@Injectable()
export class RecommendationsService {
  constructor(private readonly db: DatabaseService) {}

  propose(incidentId: string, input: ProposeRecommendation, proposedBy: string) {
    const proposal = input.proposal.trim();
    if (!safeAdvice(proposal)) {
      throw new BadRequestException({
        code: 'UNSAFE_PROPOSAL',
        message: 'Provide a plain advisory proposal',
      });
    }
    const evidenceIds = input.evidenceIds.map((id) => id.toLowerCase());
    return this.db.$transaction(async (tx) => {
      const run = await tx.correlationRun.findFirst({
        where: { id: input.correlationRunId, incidentId },
        select: {
          id: true,
          status: true,
          report: true,
          investigation: { select: { id: true, status: true } },
        },
      });
      if (!run)
        throw new NotFoundException({
          code: 'RUN_NOT_FOUND',
          message: 'Correlation run not found',
        });
      const report = snapshot.safeParse(run.report);
      if (run.status !== 'COMPLETED' || !report.success) {
        throw new ConflictException({
          code: 'CORRELATION_REQUIRED',
          message: 'A completed correlation report is required',
        });
      }
      if (input.investigationId) {
        if (run.investigation?.id !== input.investigationId.toLowerCase()) {
          throw new NotFoundException({
            code: 'INVESTIGATION_NOT_FOUND',
            message: 'Investigation not found for this run',
          });
        }
        if (run.investigation.status !== 'COMPLETED') {
          throw new ConflictException({
            code: 'INVESTIGATION_INCOMPLETE',
            message: 'A linked investigation must be complete',
          });
        }
      }

      // The report freezes membership. Check ownership independently because the IDs live in JSON.
      const ids = new Set(report.data.evidenceIds);
      if (
        !evidenceIds.every((id) => ids.has(id)) ||
        (await tx.evidence.count({ where: { incidentId, id: { in: evidenceIds } } })) !==
          evidenceIds.length
      ) {
        throw new BadRequestException({
          code: 'INVALID_EVIDENCE',
          message: 'Cite distinct incident evidence from this report',
        });
      }
      const row = await tx.recommendation.create({
        data: {
          correlationRunId: run.id,
          investigationId: input.investigationId,
          proposal,
          evidenceIds,
          proposedBy,
        },
      });
      await tx.auditLog.create({
        data: {
          incidentId,
          actorType: 'USER',
          actorId: proposedBy,
          action: 'RECOMMENDATION_PROPOSED',
          metadata: {
            recommendationId: row.id,
            correlationRunId: run.id,
            investigationId: row.investigationId,
            evidenceIds,
          },
        },
      });
      return row;
    });
  }

  list(incidentId: string, query: PageQuery) {
    return this.db.$transaction(
      async (tx) => {
        await requireIncident(tx, incidentId);
        const where = { correlationRun: { incidentId } };
        const items = await tx.recommendation.findMany({
          where,
          ...windowFor(query),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        return pageOf(query, items, await tx.recommendation.count({ where }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  review(id: string, input: ReviewRecommendation, reviewedBy: string) {
    return this.db.$transaction(async (tx) => {
      const proposal = await tx.recommendation.findUnique({
        where: { id },
        select: { proposedBy: true, correlationRun: { select: { incidentId: true } } },
      });
      if (!proposal)
        throw new NotFoundException({
          code: 'RECOMMENDATION_NOT_FOUND',
          message: 'Recommendation not found',
        });
      if (proposal.proposedBy === reviewedBy) {
        throw new ForbiddenException({
          code: 'SELF_REVIEW',
          message: 'A different reviewer is required',
        });
      }

      // Only the writer that changed PENDING can record a decision in the audit history.
      const [reviewed] = await tx.recommendation.updateManyAndReturn({
        where: { id, status: 'PENDING', proposedBy: { not: reviewedBy } },
        data: {
          status: input.decision,
          reviewedBy,
          reviewedAt: new Date(),
          reason: input.reason.trim(),
        },
      });
      if (!reviewed)
        throw new ConflictException({
          code: 'ALREADY_REVIEWED',
          message: 'A decision is already recorded',
        });
      await tx.auditLog.create({
        data: {
          incidentId: proposal.correlationRun.incidentId,
          actorType: 'USER',
          actorId: reviewedBy,
          action: 'RECOMMENDATION_' + reviewed.status,
          metadata: { recommendationId: reviewed.id, decision: reviewed.status },
        },
      });
      return reviewed;
    });
  }
}
