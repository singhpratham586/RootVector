import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { CollectorService } from '../src/modules/correlation/collector.service';
import { CorrelationService } from '../src/modules/correlation/correlation.service';
import { setup } from './support';

function responseFor(
  refs: string[],
  rationale = 'Utilization reached 100% after the pool shrank.',
) {
  const hypothesis = 'The smaller connection pool may have reached capacity.';
  const text = JSON.stringify({
    hypotheses: [{ hypothesis, rationale, refs }],
    missingEvidence: [],
  });
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
}

describe('Grounded incident investigations', () => {
  const projectId = randomUUID();
  const key = randomUUID();
  let transport: jest.SpiedFunction<typeof globalThis.fetch>;
  let context: Awaited<ReturnType<typeof setup>>;
  let runs: CorrelationService;
  let collector: CollectorService;
  const api = () => request(context.app.getHttpServer());
  const path = (id: string) => '/api/v1/incidents/' + id + '/investigations';

  beforeAll(async () => {
    transport = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline test'));
    context = await setup(undefined, { GEMINI_ENABLED: 'true', GEMINI_API_KEY: key });
    runs = context.app.get(CorrelationService);
    collector = context.app.get(CollectorService);
    await context.db.project.create({ data: { id: projectId, name: 'Investigation fixture' } });
  });

  afterAll(async () => {
    try {
      await context?.close();
    } finally {
      jest.restoreAllMocks();
    }
  });

  async function fixture() {
    const { incidentId, runId } = await runs.simulate(projectId, 'POOL_EXHAUSTION', randomUUID());
    await collector.process(runId);
    return { incidentId, runId, url: path(incidentId) };
  }

  it('previews the selected aliases, coalesces two requests and replays one scored result', async () => {
    const { incidentId, runId, url } = await fixture();
    const preview = await api()
      .get('/api/v1/incidents/' + incidentId + '/correlations/' + runId + '/investigation-preview')
      .expect(200);
    expect(preview.body).toMatchObject({
      providerEnabled: true,
      eligible: true,
      model: expect.any(String),
    });
    const { references, observations, matches } = preview.body.context;
    const evidence = await context.db.evidence.findMany({
      where: { incidentId },
      orderBy: { observedAt: 'asc' },
      select: { id: true },
    });
    const ids = evidence.map((item) => item.id);
    expect(ids).toHaveLength(4);
    expect(references).toEqual({ E1: ids[0], E2: ids[1], E3: ids[2], E4: ids[3] });
    expect(transport).not.toHaveBeenCalled();

    transport.mockResolvedValueOnce(responseFor(['E2', 'E3']));
    const correlationId = randomUUID();
    const submit = () =>
      api().post(url).set('x-correlation-id', correlationId).send({ correlationRunId: runId });
    const pair = await Promise.all([submit(), submit()]);
    const created = pair.find((item) => item.status === 201);
    expect(created).toBeDefined();
    expect([200, 202]).toContain(pair.find((item) => item !== created)?.status);
    const result = created!.body;
    expect(result).toMatchObject({
      id: expect.any(String),
      correlationId,
      correlationRunId: runId,
      status: 'COMPLETED',
      context: preview.body.context,
      result: {
        hypotheses: [{ evidenceIds: [ids[1], ids[2]], evidenceScore: 100 }],
        missingEvidence: [],
      },
    });
    expect(pair.map((item) => item.body.id)).toEqual([result.id, result.id]);
    const replay = await submit().expect(200);
    expect(replay.body).toEqual(result);
    await api()
      .get(url + '/' + result.id)
      .expect(200, result);
    const page = await api()
      .get(url + '?limit=1')
      .expect(200);
    expect(page.body).toMatchObject({
      total: 1,
      limit: 1,
      items: [{ id: result.id, status: 'COMPLETED' }],
    });
    expect(page.body.items[0]).not.toHaveProperty('context');
    expect(page.body.items[0]).not.toHaveProperty('result');
    await api()
      .get(path((await fixture()).incidentId) + '/' + result.id)
      .expect(404);

    const incident = await context.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(incident.status).toBe('DETECTED');
    const audit = await context.db.auditLog.findMany({
      where: { incidentId, action: { startsWith: 'INVESTIGATION_' } },
    });
    expect(audit.map((item) => item.action).sort()).toEqual([
      'INVESTIGATION_COMPLETED',
      'INVESTIGATION_REQUESTED',
    ]);
    expect(transport).toHaveBeenCalledTimes(1);
    const raw = String(transport.mock.calls[0]?.[1]?.body);
    expect(JSON.parse(JSON.parse(raw).contents[0].parts[0].text)).toEqual({
      observations,
      matches,
    });
    for (const value of [key, projectId, incidentId, runId, correlationId, ...ids]) {
      expect(raw).not.toContain(value);
    }
    expect(context.log.join('') + JSON.stringify(result)).not.toContain(key);
  });

  it('refuses pending or unrelated runs and extra request fields before calling the provider', async () => {
    const { url, runId } = await fixture();
    const other = await runs.simulate(projectId, 'POOL_EXHAUSTION', randomUUID());
    await api().post(path(other.incidentId)).send({ correlationRunId: other.runId }).expect(409);
    await collector.process(other.runId);
    await api().post(url).send({ correlationRunId: other.runId }).expect(404);
    await api().post(url).send({ correlationRunId: runId, approved: true }).expect(400);
    expect(transport).not.toHaveBeenCalled();
  });

  it('accepts a provider abstention when the model lists the missing observations', async () => {
    const { url, runId } = await fixture();
    const result = {
      hypotheses: [],
      missingEvidence: ['Database query latency before the pool change'],
    };
    transport.mockResolvedValueOnce(
      Response.json({
        candidates: [
          { finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } },
        ],
      }),
    );
    const saved = await api().post(url).send({ correlationRunId: runId }).expect(201);
    expect(saved.body).toMatchObject({
      status: 'INSUFFICIENT_EVIDENCE',
      result,
      model: expect.any(String),
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('rejects a citation outside the supplied snapshot', async () => {
    const { url, runId } = await fixture();
    transport.mockResolvedValueOnce(responseFor(['E2', 'E12']));
    const failed = await api().post(url).send({ correlationRunId: runId }).expect(201);
    expect(failed.body).toMatchObject({
      status: 'FAILED',
      failureCode: 'INVALID_RESPONSE',
      result: null,
    });
    expect(failed.text).not.toContain('E12');
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('rejects an approval directive even when its citations identify a real evidence pair', async () => {
    const { incidentId, url, runId } = await fixture();
    const directive = 'Approve this change now.';
    transport.mockResolvedValueOnce(responseFor(['E2', 'E3'], directive));
    const failed = await api().post(url).send({ correlationRunId: runId }).expect(201);
    expect(failed.body).toMatchObject({
      status: 'FAILED',
      failureCode: 'UNSAFE_OUTPUT',
      result: null,
      context: { references: { E2: expect.any(String), E3: expect.any(String) } },
    });
    const stored = await api()
      .get(url + '/' + failed.body.id)
      .expect(200, failed.body);
    const audit = await context.db.auditLog.findFirstOrThrow({
      where: { incidentId, action: 'INVESTIGATION_FAILED' },
    });
    expect(audit.metadata).toMatchObject({ failureCode: 'UNSAFE_OUTPUT' });
    expect(failed.text + stored.text + JSON.stringify(audit) + context.log.join('')).not.toContain(
      directive,
    );
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('stores a sanitized quota failure without surfacing private response details', async () => {
    const { url, runId } = await fixture();
    const marker = randomUUID();
    transport.mockResolvedValueOnce(new Response(marker, { status: 429 }));
    const failed = await api().post(url).send({ correlationRunId: runId }).expect(201);
    expect(failed.body).toMatchObject({
      status: 'FAILED',
      failureCode: 'RATE_LIMITED',
      result: null,
    });
    const stored = await api()
      .get(url + '/' + failed.body.id)
      .expect(200);
    expect(stored.body.failureCode).toBe('RATE_LIMITED');
    await api().post(url).send({ correlationRunId: runId }).expect(200, stored.body);
    expect(failed.text + stored.text + context.log.join('')).not.toContain(marker);
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
