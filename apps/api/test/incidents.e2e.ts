import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { setup } from './support';

const projects = '/api/v1/projects';
const incidents = '/api/v1/incidents';
const incident = { title: 'Checkout timed out', severity: 'SEV2' };
const evidence = {
  type: 'LOG',
  source: 'checkout-worker',
  title: 'Database pool timeout',
  content: 'Waited 2000 ms for a connection',
  metadata: { poolSize: 10, available: 0 },
};

describe('Incident management', () => {
  let context: Awaited<ReturnType<typeof setup>>;
  let projectId: string;
  const api = () => request(context.app.getHttpServer());

  async function createProject(): Promise<string> {
    const result = await api().post(projects).send({ name: 'Checkout' }).expect(201);
    return result.body.id;
  }

  async function createIncident(overrides: Record<string, string> = {}): Promise<string> {
    const result = await api()
      .post(incidents)
      .send({ projectId, ...incident, ...overrides })
      .expect(201);
    return result.body.id;
  }

  function transition(id: string, status: string) {
    return api().patch(`${incidents}/${id}/status`).send({ status });
  }

  async function audit(id: string) {
    const result = await api().get(`${incidents}/${id}/audit`).expect(200);
    return result.body.items;
  }

  beforeAll(async () => {
    context = await setup();
    projectId = await createProject();
  });

  afterAll(async () => {
    await context?.close();
  });

  it('creates a project and exposes it by ID and in the project list', async () => {
    const input = { name: 'Inventory', description: 'Checks warehouse capacity' };
    const created = await api().post(projects).send(input).expect(201);
    expect(created.body).toMatchObject({ ...input, id: expect.any(String) });
    await api().get(`${projects}/${created.body.id}`).expect(200, created.body);
    const list = await api().get(projects).expect(200);
    expect(list.body.items).toContainEqual(created.body);
  });

  it.each([{}, { name: '  ' }, { name: 'Inventory', id: randomUUID() }])(
    'rejects invalid project data %j',
    async (input) => {
      await api().post(projects).send(input).expect(400);
    },
  );

  it('returns a new incident and its server-attributed creation record', async () => {
    const created = await api()
      .post(incidents)
      .send({ projectId, ...incident, detectedAt: '2026-03-01T12:30:00+05:30' })
      .expect(201);
    expect(created.body).toMatchObject({
      ...incident,
      projectId,
      status: 'DETECTED',
      source: 'MANUAL',
      detectedAt: '2026-03-01T07:00:00.000Z',
      resolvedAt: null,
    });
    const id: string = created.body.id;
    await api().get(`${incidents}/${id}`).expect(200, created.body);
    expect(await audit(id)).toMatchObject([
      {
        incidentId: id,
        action: 'INCIDENT_CREATED',
        actorType: 'USER',
        actorId: null,
        metadata: { status: 'DETECTED' },
      },
    ]);
  });

  it.each([
    { severity: 'SEV0' },
    { status: 'CLOSED' },
    { projectId: 'not-a-uuid' },
    { source: 'GITLAB' },
    { actorType: 'SYSTEM' },
    { actorId: randomUUID() },
    { detectedAt: '2026-03-01T07:00:00' },
  ])('rejects invalid or protected incident fields %j', async (input) => {
    await api()
      .post(incidents)
      .send({ projectId, ...incident, ...input })
      .expect(400);
  });

  it('rejects incidents for an unknown project', async () => {
    const result = await api()
      .post(incidents)
      .send({ ...incident, projectId: randomUUID() })
      .expect(404);
    expect(result.body.code).toBe('PROJECT_NOT_FOUND');
  });

  it('distinguishes malformed IDs from missing incidents and their collections', async () => {
    const missing = randomUUID();
    for (const suffix of ['', '/evidence', '/audit']) {
      await api().get(`${incidents}/invalid${suffix}`).expect(400);
      const result = await api().get(`${incidents}/${missing}${suffix}`).expect(404);
      expect(result.body).toMatchObject({
        statusCode: 404,
        code: 'INCIDENT_NOT_FOUND',
        message: expect.any(String),
        requestId: expect.any(String),
        timestamp: expect.any(String),
      });
    }
    await api().post(`${incidents}/${missing}/evidence`).send(evidence).expect(404);
    await transition(missing, 'INVESTIGATING').expect(404);
  });

  it('pages one project by detection time and counts only matching rows', async () => {
    const scope = { projectId: await createProject() };
    const newer = await createIncident({ ...scope, detectedAt: '2026-03-02T07:00:00Z' });
    const older = await createIncident({
      ...scope,
      detectedAt: '2026-03-01T07:00:00Z',
      severity: 'SEV1',
    });
    await createIncident();
    await transition(older, 'INVESTIGATING').expect(200);

    const list = async (query: Record<string, string | number>) => {
      const result = await api()
        .get(incidents)
        .query({ ...scope, ...query })
        .expect(200);
      return result.body;
    };
    expect(await list({ limit: 1 })).toMatchObject({
      items: [{ id: newer }],
      page: 1,
      limit: 1,
      total: 2,
    });
    expect(await list({ limit: 1, page: 2 })).toMatchObject({
      items: [{ id: older }],
      page: 2,
      total: 2,
    });
    expect(await list({ sort: 'asc' })).toMatchObject({ items: [{ id: older }, { id: newer }] });
    expect(await list({ severity: 'SEV1' })).toMatchObject({ items: [{ id: older }], total: 1 });
    expect(await list({ status: 'DETECTED' })).toMatchObject({ items: [{ id: newer }], total: 1 });
    expect(await list({ severity: 'SEV1', status: 'DETECTED' })).toMatchObject({
      items: [],
      total: 0,
    });
  });

  it.each(['limit=101', 'page=0', 'limit=2&limit=3', 'sort=title', 'status=UNKNOWN'])(
    'rejects invalid incident query %s',
    async (query) => {
      await api().get(`${incidents}?${query}`).expect(400);
    },
  );

  it('allows a review to return to investigation and preserves the resolution time on closure', async () => {
    const id = await createIncident();
    for (const status of ['INVESTIGATING', 'AWAITING_REVIEW', 'INVESTIGATING', 'AWAITING_REVIEW']) {
      const result = await transition(id, status).expect(200);
      expect(result.body).toMatchObject({ status, resolvedAt: null });
    }
    const resolved = await transition(id, 'RESOLVED').expect(200);
    expect(resolved.body).toMatchObject({ status: 'RESOLVED', resolvedAt: expect.any(String) });
    const closed = await transition(id, 'CLOSED').expect(200);
    expect(closed.body).toMatchObject({ status: 'CLOSED', resolvedAt: resolved.body.resolvedAt });
    await transition(id, 'INVESTIGATING').expect(409);
  });

  it('leaves state and audit history intact when a transition skips review', async () => {
    const id = await createIncident();
    const result = await transition(id, 'RESOLVED').expect(409);
    expect(result.body.code).toBe('INVALID_STATUS_TRANSITION');
    const current = await api().get(`${incidents}/${id}`).expect(200);
    expect(current.body).toMatchObject({ status: 'DETECTED', resolvedAt: null });
    expect(await audit(id)).toMatchObject([{ action: 'INCIDENT_CREATED' }]);
  });

  it('stores observations on their incident and audits the evidence ID', async () => {
    const id = await createIncident();
    const path = `${incidents}/${id}/evidence`;
    const created = await api().post(path).send(evidence).expect(201);
    expect(created.body).toMatchObject({ ...evidence, incidentId: id, id: expect.any(String) });
    const list = await api().get(path).expect(200);
    expect(list.body).toMatchObject({ items: [created.body], total: 1 });
    const other = await createIncident();
    const unrelated = await api().get(`${incidents}/${other}/evidence`).expect(200);
    expect(unrelated.body.items).toEqual([]);
    expect(await audit(id)).toMatchObject([
      { action: 'INCIDENT_CREATED' },
      {
        action: 'EVIDENCE_ADDED',
        actorType: 'USER',
        actorId: null,
        metadata: { evidenceId: created.body.id },
      },
    ]);
  });

  it('rejects attempts to impersonate trusted actors when changing status or adding evidence', async () => {
    const id = await createIncident();
    await api()
      .patch(`${incidents}/${id}/status`)
      .send({ status: 'INVESTIGATING', actorType: 'AGENT' })
      .expect(400);
    await api()
      .post(`${incidents}/${id}/evidence`)
      .send({ ...evidence, actorType: 'SYSTEM' })
      .expect(400);
    expect(await audit(id)).toHaveLength(1);
  });

  it('commits exactly one of two competing review decisions and only audits the winner', async () => {
    const id = await createIncident();
    await transition(id, 'INVESTIGATING').expect(200);
    await transition(id, 'AWAITING_REVIEW').expect(200);
    // Neither destination can transition directly to the other.
    const responses = await Promise.all([
      transition(id, 'INVESTIGATING'),
      transition(id, 'RESOLVED'),
    ]);
    expect(responses.map((result) => result.status).sort()).toEqual([200, 409]);
    const winner = responses.find((result) => result.status === 200)?.body.status;
    expect(['INVESTIGATING', 'RESOLVED']).toContain(winner);
    const conflict = responses.find((result) => result.status === 409);
    expect(['INCIDENT_CONFLICT', 'INVALID_STATUS_TRANSITION']).toContain(conflict?.body.code);
    const current = await api().get(`${incidents}/${id}`).expect(200);
    expect(current.body.status).toBe(winner);
    expect(await audit(id)).toMatchObject([
      { action: 'INCIDENT_CREATED' },
      { action: 'STATUS_CHANGED', metadata: { from: 'DETECTED', to: 'INVESTIGATING' } },
      { action: 'STATUS_CHANGED', metadata: { from: 'INVESTIGATING', to: 'AWAITING_REVIEW' } },
      {
        action: 'STATUS_CHANGED',
        actorType: 'USER',
        actorId: null,
        metadata: { from: 'AWAITING_REVIEW', to: winner },
      },
    ]);
  });
});
