import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { CollectorService } from '../src/modules/correlation/collector.service';
import { CorrelationService } from '../src/modules/correlation/correlation.service';
import { RecommendationsService } from '../src/modules/recommendations/recommendations.service';
import { setup } from './support';

describe('Human recommendation review', () => {
  const operator = randomUUID();
  const reviewer = randomUUID();
  const projectId = randomUUID();
  let context: Awaited<ReturnType<typeof setup>>;
  const api = () => request(context.app.getHttpServer());
  const review = (id: string) => '/api/v1/recommendations/' + id + '/review';
  const proposal = 'Compare pool limits and query duration before changing capacity.';
  const approve = {
    decision: 'APPROVED',
    reason: 'The measurements support a capacity review.',
  } as const;
  const reject = { decision: 'REJECTED', reason: 'Collect traffic data first.' } as const;

  beforeAll(async () => {
    context = await setup(undefined, { OPERATOR_TOKEN: operator, REVIEWER_TOKEN: reviewer });
    await context.db.project.create({ data: { id: projectId, name: 'Review exercise' } });
  });
  afterAll(async () => {
    await context?.close();
  });

  async function fixture() {
    const { incidentId, runId } = await context.app
      .get(CorrelationService)
      .simulate(projectId, 'POOL_EXHAUSTION', randomUUID());
    await context.app.get(CollectorService).process(runId);
    const rows = await context.db.evidence.findMany({
      where: { incidentId },
      take: 2,
      select: { id: true },
    });
    const data = { correlationRunId: runId, proposal, evidenceIds: rows.map((row) => row.id) };
    const url = '/api/v1/incidents/' + incidentId + '/recommendations';
    const submit = (body: object) => api().post(url).auth(operator, { type: 'bearer' }).send(body);
    return { incidentId, runId, url, submit, data };
  }

  it('binds identities to their tokens and records approval without moving the incident', async () => {
    const { incidentId, url, submit, data } = await fixture();
    await api().post(url).send(data).expect(401);
    await api().post(url).auth(reviewer, { type: 'bearer' }).send(data).expect(403);
    await submit({ ...data, proposedBy: 'someone-else' }).expect(400);
    const { body } = await submit(data).expect(201);
    expect(body).toMatchObject({
      ...data,
      status: 'PENDING',
      proposedBy: 'operator',
      reviewedBy: null,
    });
    await api().post(review(body.id)).auth(operator, { type: 'bearer' }).send(approve).expect(403);
    await expect(
      context.app.get(RecommendationsService).review(body.id, approve, body.proposedBy),
    ).rejects.toMatchObject({ status: 403 });
    const decide = (input: object) =>
      api().post(review(body.id)).auth(reviewer, { type: 'bearer' }).send(input);
    await decide({ ...approve, reviewedBy: 'someone-else' }).expect(400);
    await decide({ ...approve, reason: '   ' }).expect(400);
    await decide({ ...approve, decision: 'PENDING' }).expect(400);
    const response = await decide(approve).expect(200);
    expect(response.body).toMatchObject({
      status: 'APPROVED',
      reviewedBy: 'reviewer',
      reason: approve.reason,
      reviewedAt: expect.any(String),
    });
    await decide(reject).expect(409);
    const page = await api()
      .get(url + '?limit=1')
      .auth(reviewer, { type: 'bearer' })
      .expect(200);
    expect(page.body).toEqual({ total: 1, page: 1, limit: 1, items: [response.body] });
    const incident = await context.db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(incident.status).toBe('DETECTED');
    const events = await context.db.auditLog.findMany({
      where: { incidentId, action: { startsWith: 'RECOMMENDATION_' } },
      orderBy: { action: 'asc' },
    });
    expect(events).toMatchObject([
      {
        actorType: 'USER',
        actorId: 'reviewer',
        action: 'RECOMMENDATION_APPROVED',
        metadata: { recommendationId: body.id },
      },
      {
        actorType: 'USER',
        actorId: 'operator',
        action: 'RECOMMENDATION_PROPOSED',
        metadata: { recommendationId: body.id },
      },
    ]);
    const history = context.log.join('') + page.text + JSON.stringify(events);
    for (const token of [operator, reviewer]) expect(history).not.toContain(token);
  });

  it('rejects unsafe advice and evidence outside the completed snapshot', async () => {
    const { incidentId, submit, data } = await fixture();
    const other = await fixture();
    const late = await context.db.evidence.create({
      data: { incidentId, type: 'LOG', title: 'Later', content: 'New observation', source: 'test' },
    });
    await submit(other.data).expect(404);
    await submit({ ...data, proposal: 'kubectl rollout restart deployment/checkout' }).expect(400);
    await submit({ ...data, investigationId: null }).expect(400);
    for (const evidenceIds of [
      [],
      Array.from({ length: 7 }, () => randomUUID()),
      [...data.evidenceIds, ...data.evidenceIds],
      other.data.evidenceIds,
      [late.id],
    ]) {
      await submit({ ...data, evidenceIds }).expect(400);
    }
    const pending = await context.app.get(CorrelationService).request(incidentId, randomUUID());
    await submit({ ...data, correlationRunId: pending.runId }).expect(409);
    await context.app.get(CollectorService).process(pending.runId);
    expect(
      await context.db.recommendation.count({ where: { correlationRunId: data.correlationRunId } }),
    ).toBe(0);
  });

  it('links only a completed investigation belonging to this run', async () => {
    const { submit, data, runId } = await fixture();
    const other = await fixture();
    const investigation = await context.db.investigation.create({
      data: { correlationRunId: runId, correlationId: randomUUID(), model: 'fixture', context: {} },
    });
    const investigationId = investigation.id;
    await submit({ ...data, investigationId }).expect(409);
    await context.db.investigation.update({
      where: { id: investigationId },
      data: {
        status: 'COMPLETED',
        finishedAt: new Date(),
        result: { hypotheses: [{ evidenceIds: data.evidenceIds }] },
      },
    });
    await other.submit({ ...other.data, investigationId }).expect(404);
    const submitted = await submit({ ...data, investigationId }).expect(201);
    expect(submitted.body.investigationId).toBe(investigationId);
    const rejected = await api()
      .post(review(submitted.body.id))
      .auth(reviewer, { type: 'bearer' })
      .send(reject)
      .expect(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', reason: reject.reason });
  });

  it('commits a single final decision and audit entry when reviewers race', async () => {
    const { incidentId, submit, data } = await fixture();
    const { body } = await submit(data).expect(201);
    const responses = await Promise.all(
      [approve, reject].map((input) =>
        api().post(review(body.id)).auth(reviewer, { type: 'bearer' }).send(input),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = responses.find((response) => response.status === 200)!.body;
    const decisions = await context.db.auditLog.findMany({
      where: { incidentId, action: { in: ['RECOMMENDATION_APPROVED', 'RECOMMENDATION_REJECTED'] } },
    });
    expect(decisions).toMatchObject([
      { action: 'RECOMMENDATION_' + winner.status, metadata: { recommendationId: body.id } },
    ]);
  });
});
