import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppConfig } from '../src/config/environment';
import type { Prisma } from '../src/generated/prisma/client';
import { CollectorService } from '../src/modules/correlation/collector.service';
import { CorrelationService } from '../src/modules/correlation/correlation.service';
import { setup } from './support';

describe('GitLab evidence collection', () => {
  const projectId = randomUUID();
  const otherProject = randomUUID();
  const gitlabProjectId = randomInt(1_000_000, 2_000_000);
  let context: Awaited<ReturnType<typeof setup>>;
  let collector: CollectorService;
  let runs: CorrelationService;

  beforeAll(async () => {
    context = await setup(undefined, {
      GITLAB_LOCAL_PROJECT_ID: projectId,
      GITLAB_PROJECT_ID: String(gitlabProjectId),
    });
    collector = context.app.get(CollectorService);
    runs = context.app.get(CorrelationService);
    await context.db.project.createMany({
      data: [projectId, otherProject].map((id) => ({ id, name: 'Collector fixture' })),
    });
  });

  afterAll(async () => {
    await context?.close();
  });

  function event(receivedAt: Date): Prisma.GitLabEventCreateManyInput {
    return {
      id: randomUUID(),
      projectId,
      gitlabOrigin: 'https://gitlab.com',
      gitlabProjectId,
      deliveryId: randomUUID(),
      payloadDigest: randomBytes(32),
      kind: 'PIPELINE',
      pipelineId: 810,
      status: 'failed',
      ref: 'main',
      sha: 'a'.repeat(40),
      signedAt: receivedAt,
      receivedAt,
    };
  }

  async function incident(detectedAt: Date) {
    return context.db.incident.create({
      data: { projectId, title: 'Check CI', severity: 'SEV3', detectedAt },
    });
  }

  it('imports only scoped failed deliveries once across retries and a subsequent run', async () => {
    const detected = new Date('2026-01-01T10:00:00Z');
    const { id: incidentId } = await incident(detected);
    const pipeline = event(detected);
    const job = event(new Date(detected.getTime() - 30_000));
    await context.db.gitLabEvent.createMany({
      data: [
        pipeline,
        { ...job, kind: 'JOB', jobId: 909, stage: 'test', jobName: 'Unit tests' },
        { ...event(detected), projectId: otherProject },
        { ...event(detected), gitlabOrigin: 'https://gitlab.example' },
        { ...event(detected), gitlabProjectId: gitlabProjectId + 1 },
        { ...event(detected), status: 'success' },
        event(new Date(detected.getTime() - 900_001)),
        event(new Date(detected.getTime() + 900_001)),
      ],
    });

    const path = '/api/v1/incidents/' + incidentId + '/correlations';
    const api = request(context.app.getHttpServer());
    const first = await api.post(path).expect(202);
    const runId: string = first.body.runId;
    await api.post(path).expect(202, first.body);
    const results = await Promise.all([collector.process(runId), collector.process(runId)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    await collector.process(runId);
    await collector.fail(runId);

    const where = { incidentId };
    const evidence = await context.db.evidence.findMany({ where, orderBy: { observedAt: 'asc' } });
    expect(evidence).toMatchObject([
      { gitLabEventId: job.id, source: 'gitlab', metadata: { jobId: '909', pipelineId: '810' } },
      {
        gitLabEventId: pipeline.id,
        source: 'gitlab',
        metadata: { jobId: null, pipelineId: '810' },
      },
    ]);
    const ids = evidence.map((item) => item.id);
    const report = {
      collectedCount: 2,
      truncated: false,
      evidenceIds: [...ids].reverse(),
      matches: [{ rule: 'PIPELINE_JOB_FAILURE', evidenceIds: ids }],
    };
    const response = await api.get(path + '/' + runId).expect(200);
    expect(response.body).toMatchObject({ status: 'COMPLETED', report });
    const actions = async () =>
      (await context.db.auditLog.findMany({ where })).map((entry) => entry.action).sort();
    const expected = [
      'CORRELATION_COMPLETED',
      'CORRELATION_REQUESTED',
      'EVIDENCE_ADDED',
      'EVIDENCE_ADDED',
    ];
    expect(await actions()).toEqual(expected);

    const next = await runs.request(incidentId, randomUUID());
    expect(next.runId).not.toBe(runId);
    await collector.process(next.runId);
    expect(await runs.get(incidentId, next.runId)).toMatchObject({
      report: { ...report, collectedCount: 0 },
    });
    expect(await context.db.evidence.count({ where })).toBe(2);
    expect(await actions()).toEqual(
      [...expected, 'CORRELATION_COMPLETED', 'CORRELATION_REQUESTED'].sort(),
    );
  });

  it('keeps simulated incidents separate from signed deliveries in the same window', async () => {
    await context.db.gitLabEvent.create({ data: event(new Date()) });
    const { incidentId, runId } = await runs.simulate(projectId, 'POOL_EXHAUSTION', randomUUID());
    await collector.process(runId);
    expect(await runs.get(incidentId, runId)).toMatchObject({
      status: 'COMPLETED',
      report: {
        collectedCount: 0,
        matches: [{ rule: 'POOL_SIZE_REDUCED' }, { rule: 'POOL_TIMEOUT' }],
      },
    });
    expect(
      await context.db.evidence.count({ where: { incidentId, gitLabEventId: { not: null } } }),
    ).toBe(0);
  });

  it('flags a truncated selection and retains the newest 50 deliveries', async () => {
    const detected = new Date('2026-01-02T10:00:00Z');
    const { id: incidentId } = await incident(detected);
    const data = Array.from({ length: 51 }, (_, i) => event(new Date(detected.getTime() - i)));
    await context.db.gitLabEvent.createMany({ data });
    const { runId } = await runs.request(incidentId, randomUUID());
    await collector.process(runId);
    expect(await runs.get(incidentId, runId)).toMatchObject({
      report: { collectedCount: 50, truncated: true },
    });
    const selected = await context.db.evidence.findMany({
      where: { incidentId },
      orderBy: { observedAt: 'desc' },
    });
    expect(selected.map((row) => row.gitLabEventId)).toEqual(
      data.slice(0, 50).map((row) => row.id),
    );
  });

  it('bounds the input snapshot and coalesces simultaneous requests for a new run', async () => {
    const detectedAt = new Date('2026-01-03T10:00:00Z');
    const { id: incidentId } = await incident(detectedAt);
    const data = Array.from({ length: 201 }, (_, i) => ({
      id: randomUUID(),
      incidentId,
      source: 'test',
      type: 'LOG' as const,
      title: 'Timeout',
      content: 'Observation',
      observedAt: new Date(detectedAt.getTime() - i),
    }));
    await context.db.evidence.createMany({ data });
    const receipts = await Promise.all([
      runs.request(incidentId, randomUUID()),
      runs.request(incidentId, randomUUID()),
    ]);
    expect(receipts[0]).toEqual(receipts[1]);
    const { runId } = receipts[0];
    await collector.process(runId);
    expect(await runs.get(incidentId, runId)).toMatchObject({
      status: 'COMPLETED',
      report: {
        evidenceIds: data.slice(0, 200).map((row) => row.id),
        matches: [],
        truncated: true,
      },
    });
    expect(await context.db.correlationRun.count({ where: { incidentId } })).toBe(1);
  });

  it('disables simulation before any writes in production', async () => {
    const config = context.app.get(AppConfig);
    const original = config.values.NODE_ENV;
    const before = await context.db.incident.count({ where: { projectId } });
    try {
      config.values.NODE_ENV = 'production';
      await request(context.app.getHttpServer())
        .post('/api/v1/projects/' + projectId + '/simulations')
        .send({ scenario: 'CI_FAILURE' })
        .expect(403);
    } finally {
      config.values.NODE_ENV = original;
    }
    expect(await context.db.incident.count({ where: { projectId } })).toBe(before);
  });
});
