import { randomUUID } from 'node:crypto';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { once } from 'node:events';
import request from 'supertest';
import { AppConfig } from '../src/config/environment';
import { seed } from '../prisma/seed';
import type { DatabaseService } from '../src/database/database.service';
import { RedisService } from '../src/modules/health/redis.service';
import { IncidentsService } from '../src/modules/incidents/incidents.service';
import { setup } from './support';

describe('Reliability', () => {
  let context: Awaited<ReturnType<typeof setup>>;
  const api = () => request(context.app.getHttpServer());
  const ready = '/api/v1/health/ready';
  const live = '/api/v1/health/live';
  beforeAll(async () => {
    context = await setup();
  });
  afterAll(async () => {
    await context?.close();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('survives real connection refusals without exposing connection errors', async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    server.close();
    await once(server, 'close');
    const offline = await setup(port, { CORRELATION_WORKER_ENABLED: 'true' });
    try {
      const client = request(offline.app.getHttpServer());
      const result = await client.get(ready).expect(503);
      expect(result.body.message).toContain('PostgreSQL, Redis');
      const projects = await client.get('/api/v1/projects').expect(503);
      expect(projects.text + offline.log.join('')).not.toMatch(/ECONNREFUSED|postgresql:\/\//);
      await client.get(live).expect(200);
    } finally {
      await offline.close();
    }
  });

  it('releases a stalled Redis handshake shared by concurrent checks', async () => {
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      sockets.push(socket);
      socket.resume();
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const config = context.app.get(AppConfig);
    const redis = new RedisService({
      values: { ...config.values, REDIS_URL: 'redis://127.0.0.1:' + port },
    });
    try {
      const first = redis.ping();
      expect(redis.ping()).toBe(first);
      await expect(first).rejects.toThrow();
      expect(sockets).toHaveLength(1);
    } finally {
      redis.onApplicationShutdown();
      sockets.forEach((socket) => socket.destroy());
      server.close();
    }
  });

  it('serves the Swagger interface and all documented operations', async () => {
    await api()
      .get('/docs')
      .expect(200)
      .expect(/Swagger UI/);
    const { body } = await api().get('/docs-json').expect(200);
    const endpoints = Object.entries(body.paths).flatMap(([path, actions]) =>
      Object.keys(actions as object).map((method) => method + ' ' + path),
    );
    expect(endpoints).toHaveLength(30);
    expect(endpoints).toContain('get /api/v1/session');
    expect(endpoints).toContain('post /api/v1/recommendations/{id}/review');
    expect(endpoints).toContain(
      'get /api/v1/incidents/{id}/correlations/{runId}/investigation-preview',
    );
    expect(endpoints).toContain('post /api/v1/incidents/{id}/investigations');
    expect(endpoints).toContain('get /api/v1/incidents/{id}/investigations');
    expect(endpoints).toContain('get /api/v1/incidents/{id}/investigations/{investigationId}');
    expect(endpoints).toContain('get /api/v1/metrics');
    expect(endpoints).toContain('post /api/v1/projects/{id}/simulations');
    expect(endpoints).toContain('post /api/v1/incidents/{id}/correlations');
    expect(endpoints).toContain('get /api/v1/incidents/{id}/correlations');
    expect(endpoints).toContain('get /api/v1/incidents/{id}/correlations/{runId}');
    expect(endpoints).toContain('post /api/v1/webhooks/gitlab');
    expect(endpoints).toContain('get /api/v1/projects/{id}/gitlab/events');
    expect(endpoints).toContain('get /api/v1/projects/{id}/gitlab/pipelines/{pipelineId}/jobs');
    expect(endpoints).toContain('patch /api/v1/incidents/{id}/status');
  });

  it('reports successful incident and event table queries and Redis PING', async () => {
    await api().get(live).expect(200, { status: 'ok' });
    await api().get(ready).expect(200, { status: 'ready', postgres: 'up', redis: 'up' });
  });

  it('fails readiness if the GitLab event table is unavailable', async () => {
    const probe = jest
      .spyOn(context.db.gitLabEvent, 'findFirst')
      .mockRejectedValueOnce(new Error('missing table'));
    try {
      const result = await api().get(ready).expect(503);
      expect(result.body.message).toContain('PostgreSQL');
      expect(result.text).not.toContain('missing table');
      await api().get(live).expect(200);
    } finally {
      probe.mockRestore();
    }
  });

  it.each(['PostgreSQL', 'Redis'])('reports %s failure without failing liveness', async (name) => {
    const dependency = name === 'Redis' ? context.app.get(RedisService) : context.db;
    jest.spyOn(dependency, 'ping').mockRejectedValueOnce(new Error('private driver detail'));
    const result = await api().get(ready).expect(503);
    expect(result.body.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(result.body.message).toContain(name);
    expect(result.text).not.toContain('private driver detail');
    await api().get(live).expect(200);
    await api().get(ready).expect(200);
  });

  it('uses a new request ID for each attempt and carries forward only valid correlation IDs', async () => {
    const correlation = randomUUID();
    const first = await api().get(live).set('x-correlation-id', correlation).expect(200);
    const second = await api().get(live).set('x-correlation-id', correlation).expect(200);
    expect(first.headers['x-request-id']).not.toBe(second.headers['x-request-id']);
    for (const r of [first, second]) expect(r.headers['x-correlation-id']).toBe(correlation);
    const third = await api().get(live).set('x-correlation-id', 'unsafe').expect(200);
    expect(third.headers['x-request-id']).toBe(third.headers['x-correlation-id']);
  });

  it('keeps query, credentials, submitted data and malformed JSON out of logs and errors', async () => {
    const token = randomUUID();
    const res = await api()
      .post('/api/v1/incidents?token=' + token)
      .set('Authorization', 'Bearer ' + token)
      .send({ password: token, title: token })
      .expect(400);
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
    const malformed = await api()
      .post('/api/v1/incidents')
      .type('json')
      .send('{"' + token + '":')
      .expect(400);
    const missing = await api()
      .get('/api/v1/' + token + '?token=' + token)
      .expect(404);
    expect(context.log.join('') + res.text + malformed.text + missing.text).not.toContain(token);
    const events = context.log
      .map((line) => JSON.parse(line))
      .filter((entry) => entry.requestId === res.body.requestId);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          method: 'POST',
          path: '/api/v1/incidents',
          status: 400,
          durationMs: expect.any(Number),
          time: expect.any(String),
        }),
        expect.objectContaining({ code: 'INVALID_REQUEST', statusCode: 400 }),
      ]),
    );
  });

  it('rolls back an actual incident insert when the audit operation fails', async () => {
    const db = context.db;
    const project = await db.project.create({ data: { name: 'Rollback exercise' } });
    const failing = db.$extends({
      query: {
        auditLog: {
          create() {
            throw new Error('Audit unavailable');
          },
        },
      },
    });
    const service = new IncidentsService(failing as unknown as DatabaseService);
    await expect(
      service.create({ projectId: project.id, title: 'Rollback', severity: 'SEV1' }),
    ).rejects.toThrow('Audit unavailable');
    expect(await db.incident.count({ where: { projectId: project.id } })).toBe(0);
  });

  it('keeps the same simulated rows and user records when seeding twice', async () => {
    const db = context.db;
    const project = await db.project.create({
      data: { name: 'Payment Service', description: randomUUID() },
    });
    const snapshot = async () =>
      Promise.all([
        db.project.count(),
        db.incident.count(),
        db.evidence.count(),
        db.auditLog.count(),
      ]);
    await seed(db);
    const first = await snapshot();
    await seed(db);
    expect(await snapshot()).toEqual(first);
    expect(await db.project.findUnique({ where: { id: project.id } })).toEqual(project);
    const incidents = await db.incident.findMany({
      // Runtime simulations share the same source. Only the fixed fixtures
      // have creation records from the seed actor.
      where: {
        source: 'SIMULATOR',
        auditLogs: { some: { action: 'INCIDENT_CREATED', actorId: 'local-simulator' } },
      },
      include: { evidence: true, auditLogs: true },
    });
    expect(incidents).toHaveLength(10);
    expect(new Set(incidents.map((row) => row.projectId)).size).toBe(3);
    for (const row of incidents) {
      expect(row.title).toContain('[Simulated]');
      expect(row.evidence).toHaveLength(1);
      expect(row.auditLogs.map((event) => event.action)).toContain('INCIDENT_CREATED');
    }
  });
});
