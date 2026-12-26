import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { CollectorService } from '../src/modules/correlation/collector.service';
import { setup } from './support';

describe('Correlation queue with PostgreSQL and Redis', () => {
  let context: Awaited<ReturnType<typeof setup>>;
  const api = () => request(context.app.getHttpServer());
  const projectId = randomUUID();
  const simulations = '/api/v1/projects/' + projectId + '/simulations';
  const path = (incidentId: string) => '/api/v1/incidents/' + incidentId + '/correlations';
  const create = (scenario: string) => api().post(simulations).send({ scenario }).expect(201);

  beforeAll(async () => {
    context = await setup();
    await context.db.project.create({ data: { id: projectId, name: 'Queue integration' } });
    await context.close();
  });
  beforeEach(async () => {
    context = await setup(undefined, { CORRELATION_WORKER_ENABLED: 'true' });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await context?.close();
  });

  async function waitForResult(incidentId: string, runId: string) {
    const url = path(incidentId) + '/' + runId;
    for (let i = 0; i < 100; i++) {
      const { body } = await api().get(url).expect(200);
      if (body.status !== 'PENDING') return body;
      await delay(100);
    }
    throw new Error('BullMQ did not finish the pending run');
  }

  it('rejects invalid simulation input and missing projects', async () => {
    const before = await context.db.incident.count({ where: { projectId } });
    await api().post(simulations).send({ scenario: 'OUTAGE' }).expect(400);
    await api().post(simulations).send({ scenario: 'CI_FAILURE', production: true }).expect(400);
    await api()
      .post('/api/v1/projects/' + randomUUID() + '/simulations')
      .send({ scenario: 'CI_FAILURE' })
      .expect(404);
    await api().post(path(randomUUID())).expect(404);
    expect(await context.db.incident.count({ where: { projectId } })).toBe(before);
  });

  it('recovers durable pending work after a restart and cites actual evidence', async () => {
    await context.close();
    const paused = await setup();
    let record;
    try {
      const cid = randomUUID();
      const client = request(paused.app.getHttpServer());
      const receipt = await client
        .post(simulations)
        .set('x-correlation-id', cid)
        .send({ scenario: 'POOL_EXHAUSTION' })
        .expect(201);
      const { incidentId, runId } = receipt.body;
      record = { incidentId, runId, cid };
      const pending = await client.get(path(incidentId) + '/' + runId).expect(200);
      expect(pending.body).toMatchObject({
        correlationId: cid,
        status: 'PENDING',
        finishedAt: null,
        report: null,
      });
      const parallel = await Promise.all([
        client.post(path(incidentId)),
        client.post(path(incidentId)),
      ]);
      expect(parallel.map((r) => r.body.runId)).toEqual([runId, runId]);
    } finally {
      await paused.close();
    }
    context = await setup(undefined, { CORRELATION_WORKER_ENABLED: 'true' });
    const { incidentId, runId, cid } = record;
    const result = await waitForResult(incidentId, runId);
    expect(result).toMatchObject({
      status: 'COMPLETED',
      correlationId: cid,
      report: { collectedCount: 0, truncated: false },
    });
    expect(result.report.matches.map((m: { rule: string }) => m.rule)).toEqual([
      'POOL_SIZE_REDUCED',
      'POOL_TIMEOUT',
    ]);
    const evidence = await context.db.evidence.findMany({ where: { incidentId } });
    expect(evidence).toHaveLength(4);
    for (const match of result.report.matches) {
      expect(evidence.map((item) => item.id)).toEqual(expect.arrayContaining(match.evidenceIds));
    }
    const incident = await context.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(incident).toMatchObject({ source: 'SIMULATOR', status: 'DETECTED' });
    const history = await api().get(path(incidentId)).expect(200);
    expect(history.body).toMatchObject({ total: 1, items: [{ id: runId }] });
    await api()
      .get(path(randomUUID()) + '/' + runId)
      .expect(404);
    const audit = await context.db.auditLog.findMany({ where: { incidentId } });
    expect(audit.filter((item) => item.action === 'CORRELATION_COMPLETED')).toHaveLength(1);
    expect(audit.filter((item) => item.action === 'EVIDENCE_ADDED')).toHaveLength(4);
    const metrics = await api().get('/api/v1/metrics').expect(200);
    expect(metrics.text).toContain('rootvector_correlation_events_total{outcome="completed"}');
    expect(metrics.text).not.toContain(incidentId);
  });

  it('retries a transient processor error and publishes only one report', async () => {
    const collector = context.app.get(CollectorService);
    const work = jest
      .spyOn(collector, 'process')
      .mockRejectedValueOnce(new Error('private driver message'));
    const {
      body: { incidentId, runId },
    } = await create('DEPLOYMENT_REGRESSION');
    const result = await waitForResult(incidentId, runId);
    expect(result.report.matches).toMatchObject([{ rule: 'DEPLOYMENT_5XX' }]);
    expect(work.mock.calls.filter(([id]) => id === runId)).toHaveLength(2);
    expect(
      await context.db.auditLog.count({ where: { incidentId, action: 'CORRELATION_COMPLETED' } }),
    ).toBe(1);
    expect(JSON.stringify(result) + context.log.join('')).not.toContain('private driver message');
  });

  it('records a terminal failure after three attempts and allows a new run', async () => {
    const collector = context.app.get(CollectorService);
    const work = jest.spyOn(collector, 'process').mockRejectedValue(new Error('unavailable'));
    const {
      body: { incidentId, runId },
    } = await create('CI_FAILURE');
    expect(await waitForResult(incidentId, runId)).toMatchObject({
      status: 'FAILED',
      report: null,
    });
    expect(work.mock.calls.filter(([id]) => id === runId)).toHaveLength(3);
    work.mockRestore();
    expect(
      await context.db.auditLog.count({ where: { incidentId, action: 'CORRELATION_FAILED' } }),
    ).toBe(1);
    const next = await api().post(path(incidentId)).expect(202);
    expect(next.body.runId).not.toBe(runId);
    const result = await waitForResult(incidentId, next.body.runId);
    expect(result.report.matches).toMatchObject([{ rule: 'PIPELINE_JOB_FAILURE' }]);
  });
});
