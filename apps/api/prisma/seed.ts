import { loadEnv } from '../src/config/load-env';
import { createClient } from '../src/database/client';
import type {
  EvidenceType,
  IncidentSeverity,
  IncidentStatus,
  Prisma,
  PrismaClient,
} from '../src/generated/prisma/client';

const projects = {
  payments: { id: sampleId('project', 1), name: 'Payment Service' },
  auth: { id: sampleId('project', 2), name: 'Authentication Service' },
  orders: { id: sampleId('project', 3), name: 'Order Processing Service' },
};
const projectDescription = 'Simulated service for local incident exercises.';

interface Scenario {
  number: number;
  project: keyof typeof projects;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  type: EvidenceType;
  observation: string;
  content: string;
}

const scenarios: Scenario[] = [
  {
    number: 1,
    project: 'payments',
    title: 'Database connection exhaustion at checkout',
    severity: 'SEV1',
    status: 'INVESTIGATING',
    type: 'METRIC',
    observation: 'Connection pool saturation',
    content: 'All 20 connections were busy. 46 requests waited more than two seconds.',
  },
  {
    number: 2,
    project: 'auth',
    title: 'Environment configuration failure during startup',
    severity: 'SEV2',
    status: 'RESOLVED',
    type: 'CONFIGURATION',
    observation: 'Missing issuer setting',
    content: 'Startup validation rejected a missing issuer URL before opening the HTTP listener.',
  },
  {
    number: 3,
    project: 'orders',
    title: 'Dependency incompatibility in the order worker',
    severity: 'SEV3',
    status: 'AWAITING_REVIEW',
    type: 'PIPELINE',
    observation: 'Adapter contract test failure',
    content: 'The upgraded client returned a string where the adapter expected a numeric order ID.',
  },
  {
    number: 4,
    project: 'payments',
    title: 'Failed migration blocks ledger release',
    severity: 'SEV2',
    status: 'DETECTED',
    type: 'LOG',
    observation: 'Conflicting ledger entries',
    content: 'Migration stopped while adding a unique index. Two entries shared one reference.',
  },
  {
    number: 5,
    project: 'orders',
    title: 'Upstream API timeout during inventory reservation',
    severity: 'SEV2',
    status: 'INVESTIGATING',
    type: 'LOG',
    observation: 'Reservation deadline exceeded',
    content: 'The inventory endpoint did not respond within the three-second request budget.',
  },
  {
    number: 6,
    project: 'auth',
    title: 'Memory pressure on session refresh',
    severity: 'SEV3',
    status: 'CLOSED',
    type: 'METRIC',
    observation: 'Heap growth',
    content: 'Heap usage grew from 140 MiB to 490 MiB during the refresh burst.',
  },
  {
    number: 7,
    project: 'orders',
    title: 'Queue backlog delays dispatch notifications',
    severity: 'SEV3',
    status: 'DETECTED',
    type: 'METRIC',
    observation: 'Oldest pending job',
    content: 'The oldest dispatch message waited 18 minutes while two consumers were offline.',
  },
  {
    number: 8,
    project: 'payments',
    title: 'Deployment regression in receipt rendering',
    severity: 'SEV4',
    status: 'AWAITING_REVIEW',
    type: 'DEPLOYMENT',
    observation: 'Receipt template rollout',
    content: 'Rendering errors first appeared two minutes after the new template reached checkout.',
  },
  {
    number: 9,
    project: 'auth',
    title: 'Increased HTTP error rates on sign-in',
    severity: 'SEV1',
    status: 'INVESTIGATING',
    type: 'METRIC',
    observation: 'Sign-in response codes',
    content: 'The five-minute share of requests returning HTTP 503 rose from 0.1% to 14%.',
  },
  {
    number: 10,
    project: 'orders',
    title: 'Service initialization failure in the pricing module',
    severity: 'SEV2',
    status: 'DETECTED',
    type: 'LOG',
    observation: 'Pricing table unavailable',
    content:
      'The process stopped during initialization because the pricing table could not be loaded.',
  },
];

// Reserve one stable UUID per fixture, independent of array order and display names.
function sampleId(kind: 'project' | 'incident' | 'evidence' | 'audit', number: number, step = 0) {
  const group = { project: 1, incident: 2, evidence: 3, audit: 4 }[kind];
  return `afe2900${group}-3b0e-4522-8e51-${String(number).padStart(10, '0')}${String(step).padStart(2, '0')}`;
}

const timeline: IncidentStatus[] = [
  'DETECTED',
  'INVESTIGATING',
  'AWAITING_REVIEW',
  'RESOLVED',
  'CLOSED',
];

async function insertScenario(tx: Prisma.TransactionClient, scenario: Scenario) {
  const { number, project, title, severity, status, type, observation, content } = scenario;
  const id = sampleId('incident', number);
  const evidenceId = sampleId('evidence', number);
  const at = (minute: number) => new Date(Date.UTC(2026, 5, number, 9, minute));
  const stage = timeline.indexOf(status);

  const created = await tx.incident.createMany({
    data: {
      id,
      projectId: projects[project].id,
      title: `[Simulated] ${title}`,
      description: 'Simulated incident for local development.',
      severity,
      status,
      source: 'SIMULATOR',
      detectedAt: at(0),
      createdAt: at(0),
      updatedAt: at(stage * 5),
      resolvedAt: status === 'RESOLVED' || status === 'CLOSED' ? at(15) : null,
    },
    skipDuplicates: true,
  });

  // An existing incident may have been edited or created independently.
  if (created.count === 0) return;

  await tx.evidence.create({
    data: {
      id: evidenceId,
      incidentId: id,
      type,
      title: `[Simulated] ${observation}`,
      content: `[Simulated] ${content}`,
      source: 'Local simulator',
      metadata: { simulated: true },
      observedAt: at(-1),
      createdAt: at(1),
    },
  });

  const events: Prisma.AuditLogCreateManyInput[] = [];
  function record(minute: number, action: string, details: Record<string, string>) {
    events.push({
      id: sampleId('audit', number, events.length),
      incidentId: id,
      action,
      actorType: 'SYSTEM',
      actorId: 'local-simulator',
      metadata: { simulated: true, ...details },
      createdAt: at(minute),
    });
  }

  record(0, 'INCIDENT_CREATED', { status: 'DETECTED' });
  record(1, 'EVIDENCE_ADDED', { evidenceId });
  let from: IncidentStatus = 'DETECTED';
  for (const [index, to] of timeline.slice(1, stage + 1).entries()) {
    record((index + 1) * 5, 'STATUS_CHANGED', { from, to });
    from = to;
  }
  await tx.auditLog.createMany({ data: events });
}

export async function seed(db: PrismaClient) {
  const createdAt = new Date('2026-06-01T08:00:00.000Z');
  await db.$transaction(async (tx) => {
    const rows = Object.values(projects);
    await tx.project.createMany({
      data: rows.map((project) => ({
        ...project,
        description: projectDescription,
        createdAt,
        updatedAt: createdAt,
      })),
      skipDuplicates: true,
    });

    const sampleProjects = await tx.project.findMany({
      where: { id: { in: rows.map((row) => row.id) }, description: projectDescription },
      select: { id: true },
    });
    const ids = new Set(sampleProjects.map((row) => row.id));
    for (const scenario of scenarios) {
      if (ids.has(projects[scenario.project].id)) await insertScenario(tx, scenario);
    }
  });
}

async function run() {
  loadEnv();
  const { NODE_ENV, DATABASE_URL } = process.env;
  if ((NODE_ENV !== 'development' && NODE_ENV !== 'test') || !DATABASE_URL) {
    throw new Error('Local database configuration required');
  }

  const db = createClient(DATABASE_URL);
  try {
    await seed(db);
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  void run().catch(() => {
    console.error(
      'Seed failed. Check the development or test environment and database migrations.',
    );
    process.exitCode = 1;
  });
}
