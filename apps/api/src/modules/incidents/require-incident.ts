import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

export async function requireIncident(db: Prisma.TransactionClient, id: string) {
  const incident = await db.incident.findUnique({ where: { id } });
  if (!incident) {
    throw new NotFoundException({ code: 'INCIDENT_NOT_FOUND', message: 'Incident not found' });
  }
  return incident;
}
