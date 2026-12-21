import type { IncidentStatus } from '../../generated/prisma/client';

const transitions: Record<IncidentStatus, readonly IncidentStatus[]> = {
  DETECTED: ['INVESTIGATING'],
  INVESTIGATING: ['AWAITING_REVIEW'],
  AWAITING_REVIEW: ['INVESTIGATING', 'RESOLVED'],
  RESOLVED: ['CLOSED'],
  CLOSED: [],
};

export function canTransition(from: IncidentStatus, to: IncidentStatus): boolean {
  return transitions[from].includes(to);
}
