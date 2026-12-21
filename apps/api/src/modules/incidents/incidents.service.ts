import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { type PageQuery, pageOf, windowFor } from '../../common/pagination';
import { DatabaseService } from '../../database/database.service';
import type { IncidentStatus } from '../../generated/prisma/client';
import type { CreateIncidentDto, IncidentQuery } from './incidents.dto';
import { canTransition } from './lifecycle';
import { requireIncident } from './require-incident';

@Injectable()
export class IncidentsService {
  constructor(private readonly db: DatabaseService) {}

  create(input: CreateIncidentDto) {
    return this.db.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: input.projectId },
        select: { id: true },
      });
      if (!project) {
        throw new NotFoundException({ code: 'PROJECT_NOT_FOUND', message: 'Project not found' });
      }

      const incident = await tx.incident.create({
        data: {
          projectId: project.id,
          title: input.title.trim(),
          description: input.description,
          severity: input.severity,
          detectedAt: input.detectedAt,
        },
      });
      await tx.auditLog.create({
        data: {
          incidentId: incident.id,
          action: 'INCIDENT_CREATED',
          actorType: 'USER',
          metadata: { status: incident.status },
        },
      });
      return incident;
    });
  }

  async list(query: IncidentQuery) {
    const { projectId, severity, status, sort } = query;
    const where = { projectId, severity, status };
    // Read the page and its total from one snapshot during concurrent inserts.
    const [items, total] = await this.db.$transaction(
      [
        this.db.incident.findMany({
          ...windowFor(query),
          where,
          orderBy: [{ detectedAt: sort }, { id: sort }],
        }),
        this.db.incident.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return pageOf(query, items, total);
  }

  get(id: string) {
    return requireIncident(this.db, id);
  }

  changeStatus(id: string, to: IncidentStatus) {
    return this.db.$transaction(async (tx) => {
      const { status: from } = await requireIncident(tx, id);
      if (!canTransition(from, to)) {
        throw new ConflictException({
          code: 'INVALID_STATUS_TRANSITION',
          message: `Cannot move an incident from ${from} to ${to}`,
        });
      }

      // A competing writer may have moved the incident since the read above.
      const [updated] = await tx.incident.updateManyAndReturn({
        where: { id, status: from },
        data: { status: to, resolvedAt: to === 'RESOLVED' ? new Date() : undefined },
      });
      if (!updated) {
        throw new ConflictException({
          code: 'INCIDENT_CONFLICT',
          message: 'Incident changed concurrently. Refresh and try again.',
        });
      }
      await tx.auditLog.create({
        data: {
          incidentId: id,
          action: 'STATUS_CHANGED',
          actorType: 'USER',
          metadata: { from, to },
        },
      });
      return updated;
    });
  }

  audit(incidentId: string, query: PageQuery) {
    return this.db.$transaction(
      async (tx) => {
        await requireIncident(tx, incidentId);
        const where = { incidentId };
        const items = await tx.auditLog.findMany({
          ...windowFor(query),
          where,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        return pageOf(query, items, await tx.auditLog.count({ where }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
