import { Injectable } from '@nestjs/common';
import { type PageQuery, pageOf, windowFor } from '../../common/pagination';
import { DatabaseService } from '../../database/database.service';
import { requireIncident } from '../incidents/require-incident';
import type { CreateEvidenceDto } from './evidence.dto';

@Injectable()
export class EvidenceService {
  constructor(private readonly db: DatabaseService) {}

  create(incidentId: string, input: CreateEvidenceDto) {
    return this.db.$transaction(async (tx) => {
      await requireIncident(tx, incidentId);
      const evidence = await tx.evidence.create({
        data: {
          incidentId,
          type: input.type,
          title: input.title.trim(),
          content: input.content,
          source: input.source.trim(),
          externalReference: input.externalReference,
          metadata: input.metadata,
          observedAt: input.observedAt,
        },
      });
      await tx.auditLog.create({
        data: {
          incidentId,
          action: 'EVIDENCE_ADDED',
          actorType: 'USER',
          metadata: { evidenceId: evidence.id },
        },
      });
      return evidence;
    });
  }

  list(incidentId: string, query: PageQuery) {
    return this.db.$transaction(
      async (tx) => {
        await requireIncident(tx, incidentId);
        const where = { incidentId };
        const items = await tx.evidence.findMany({
          ...windowFor(query),
          where,
          orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
        });
        return pageOf(query, items, await tx.evidence.count({ where }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
