import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type PageQuery, pageOf, windowFor } from '../../common/pagination';
import { AppConfig } from '../../config/environment';
import { DatabaseService } from '../../database/database.service';
import type { Prisma } from '../../generated/prisma/client';
import { requireIncident } from '../incidents/require-incident';
import { simulate, type Scenario } from '../simulations/scenarios';
import { TelemetryService } from '../telemetry/telemetry.service';

const view = {
  id: true,
  incidentId: true,
  status: true,
  createdAt: true,
  finishedAt: true,
  report: true,
  correlationId: true,
};

async function enqueue(tx: Prisma.TransactionClient, incidentId: string, correlationId: string) {
  const run = await tx.correlationRun.create({ data: { incidentId, correlationId } });
  await tx.auditLog.create({
    data: {
      incidentId,
      action: 'CORRELATION_REQUESTED',
      actorType: 'USER',
      metadata: { runId: run.id, correlationId },
    },
  });
  return { incidentId, runId: run.id };
}

@Injectable()
export class CorrelationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfig,
    private readonly telemetry: TelemetryService,
  ) {}

  async simulate(projectId: string, scenario: Scenario, correlationId: string) {
    if (this.config.values.NODE_ENV === 'production')
      throw new ForbiddenException({
        code: 'SIMULATION_DISABLED',
        message: 'Incident simulation is disabled in production',
      });
    const detectedAt = new Date();
    const { observations, ...incident } = simulate(scenario, detectedAt);
    const receipt = await this.db.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: projectId },
        select: { id: true },
      });
      if (!project)
        throw new NotFoundException({ code: 'PROJECT_NOT_FOUND', message: 'Project not found' });
      const { id: incidentId, status } = await tx.incident.create({
        data: {
          ...incident,
          projectId,
          detectedAt,
          source: 'SIMULATOR',
        },
      });
      const items = await tx.evidence.createManyAndReturn({
        data: observations.map((item) => ({ ...item, incidentId, source: 'simulator' })),
        select: { id: true },
      });
      await tx.auditLog.createMany({
        data: [
          {
            incidentId,
            action: 'INCIDENT_CREATED',
            actorType: 'SYSTEM',
            metadata: { scenario, status },
          },
          ...items.map(({ id }) => ({
            incidentId,
            action: 'EVIDENCE_ADDED',
            actorType: 'SYSTEM' as const,
            metadata: { evidenceId: id },
          })),
        ],
      });
      return enqueue(tx, incidentId, correlationId);
    });
    this.telemetry.run('requested');
    return receipt;
  }

  async request(incidentId: string, correlationId: string) {
    const result = await this.db.$transaction(async (tx) => {
      // Serialize simultaneous requests for the same incident. Once the worker
      // commits a report, a fresh request can include newly arrived evidence.
      await tx.$queryRaw`SELECT id FROM "Incident" WHERE id = ${incidentId}::uuid FOR UPDATE`;
      const incident = await requireIncident(tx, incidentId);
      const pending = await tx.correlationRun.findFirst({
        where: { incidentId, status: 'PENDING' },
        select: { id: true },
      });
      if (pending)
        return { receipt: { incidentId: incident.id, runId: pending.id }, created: false };
      return { receipt: await enqueue(tx, incident.id, correlationId), created: true };
    });
    if (result.created) this.telemetry.run('requested');
    return result.receipt;
  }

  async get(incidentId: string, id: string) {
    const run = await this.db.correlationRun.findFirst({ where: { id, incidentId }, select: view });
    if (!run)
      throw new NotFoundException({ code: 'RUN_NOT_FOUND', message: 'Correlation run not found' });
    return run;
  }

  list(incidentId: string, query: PageQuery) {
    return this.db.$transaction(
      async (tx) => {
        await requireIncident(tx, incidentId);
        const where = { incidentId };
        const items = await tx.correlationRun.findMany({
          where,
          ...windowFor(query),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: view,
        });
        return pageOf(query, items, await tx.correlationRun.count({ where }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
