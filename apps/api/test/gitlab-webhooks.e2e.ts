import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { setup } from './support';

const receiver = '/api/v1/webhooks/gitlab';
const gitlabProjectId = randomInt(1_000_000, 1_000_000_000);
const key = randomBytes(32);
const signingToken = 'whsec_' + key.toString('base64');
const sha = randomBytes(20).toString('hex');
const sensitive = randomUUID();
const pipeline = {
  object_kind: 'pipeline',
  project: { id: gitlabProjectId },
  object_attributes: {
    id: 731,
    ref: 'main',
    sha,
    status: 'failed',
    variables: [{ key: 'DEPLOY_KEY', value: sensitive }],
  },
  user: { email: sensitive + '@example.invalid' },
};
const job = {
  object_kind: 'build',
  project_id: gitlabProjectId,
  pipeline_id: 731,
  build_id: 946,
  build_name: 'integration',
  build_stage: 'test',
  build_status: 'failed',
  ref: 'main',
  sha,
};

// Sign the exact bytes sent by Supertest, independently of the receiver implementation.
function headers(
  body: string,
  event = 'Pipeline Hook',
  id = randomUUID(),
  timestamp = Math.floor(Date.now() / 1000),
) {
  const digest = createHmac('sha256', key).update([id, timestamp, body].join('.')).digest('base64');
  return {
    'X-Gitlab-Event': event,
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': 'v1,' + digest,
  };
}

describe('Signed GitLab deliveries', () => {
  let context: Awaited<ReturnType<typeof setup>>;
  let projectId: string;
  const api = () => request(context.app.getHttpServer());
  const events = () => api().get('/api/v1/projects/' + projectId + '/gitlab/events');
  const total = async (): Promise<number> => (await events().expect(200)).body.total;
  const deliver = (raw: string, signed: Record<string, string> = headers(raw)) =>
    api().post(receiver).type('json').set(signed).send(raw);

  beforeAll(async () => {
    const initial = await setup();
    try {
      const project = await initial.db.project.create({
        data: { name: 'Simulated GitLab project' },
      });
      projectId = project.id;
    } finally {
      await initial.close();
    }
    context = await setup(undefined, {
      GITLAB_BASE_URL: 'https://gitlab.com',
      GITLAB_PROJECT_ID: String(gitlabProjectId),
      GITLAB_LOCAL_PROJECT_ID: projectId,
      GITLAB_WEBHOOK_SIGNING_TOKEN: signingToken,
      GITLAB_ACCESS_TOKEN: undefined,
    });
  });

  afterAll(async () => {
    await context?.close();
  });

  it('keeps the receiver disabled when no credentials or mapping are set', async () => {
    const disabled = await setup(undefined, {
      GITLAB_BASE_URL: undefined,
      GITLAB_PROJECT_ID: undefined,
      GITLAB_LOCAL_PROJECT_ID: undefined,
      GITLAB_WEBHOOK_SIGNING_TOKEN: undefined,
      GITLAB_ACCESS_TOKEN: undefined,
    });
    try {
      const raw = JSON.stringify(pipeline);
      await request(disabled.app.getHttpServer())
        .post(receiver)
        .type('json')
        .set(headers(raw))
        .send(raw)
        .expect(503);
    } finally {
      await disabled.close();
    }
  });

  it('validates raw bytes, accepts a matching signature in a list and projects safe fields', async () => {
    const raw = JSON.stringify(pipeline, null, 2);
    const signed = headers(raw);
    signed['webhook-signature'] =
      'v1,' + randomBytes(32).toString('base64') + ' ' + signed['webhook-signature'];
    const rejected = await deliver(JSON.stringify(pipeline), signed).expect(401);
    const created = await deliver(raw, signed).expect(201);
    expect(created.body).toMatchObject({ id: expect.any(String), duplicate: false });
    const page = await events().query({ kind: 'PIPELINE' }).expect(200);
    expect(page.body.items).toContainEqual(
      expect.objectContaining({
        id: created.body.id,
        kind: 'PIPELINE',
        pipelineId: '731',
        jobId: null,
        status: 'failed',
        ref: 'main',
        sha,
      }),
    );
    const exposed = [context.log.join(''), created.text, rejected.text, page.text].join('');
    for (const value of [signingToken, sensitive, signed['webhook-signature']]) {
      expect(exposed).not.toContain(value);
    }
    expect(await context.db.incident.count({ where: { projectId } })).toBe(0);
  });

  it('rejects non-JSON, malformed and oversized payloads without inserting them', async () => {
    const before = await total();
    const raw = JSON.stringify(pipeline);
    await api().post(receiver).type('text').set(headers(raw)).send(raw).expect(415);
    await deliver('{"object_kind":').expect(400);
    await deliver(JSON.stringify({ ...pipeline, excess: 'a'.repeat(1024 * 1024) })).expect(413);
    expect(await total()).toBe(before);
  });

  it('rejects missing, incorrect and substituted credentials before any insert', async () => {
    const before = await total();
    const raw = JSON.stringify(pipeline);
    const signed = headers(raw);
    await deliver(raw, { 'X-Gitlab-Event': 'Pipeline Hook', 'X-Gitlab-Token': sensitive }).expect(
      401,
    );
    await deliver(raw, { ...signed, 'webhook-id': randomUUID() }).expect(401);
    await deliver(raw, { ...signed, 'webhook-signature': 'v1,invalid' }).expect(401);
    await deliver(raw, { ...signed, 'webhook-timestamp': 'not-a-number' }).expect(401);
    expect(context.log.join('')).not.toContain(sensitive);
    expect(await total()).toBe(before);
  });

  it.each([-3600, 3600])(
    'refuses even valid signatures with clock skew of %i seconds',
    async (offset) => {
      const raw = JSON.stringify(pipeline);
      const timestamp = Math.floor(Date.now() / 1000) + offset;
      await deliver(raw, headers(raw, 'Pipeline Hook', randomUUID(), timestamp)).expect(401);
    },
  );

  it('checks project ownership and event shape, ignoring unsupported signed events', async () => {
    const before = await total();
    await deliver(JSON.stringify({ ...pipeline, project: { id: gitlabProjectId + 1 } })).expect(
      403,
    );
    const foreign = JSON.stringify({ ...job, project_id: gitlabProjectId + 1 });
    await deliver(foreign, headers(foreign, 'Job Hook')).expect(403);
    await deliver(JSON.stringify({ ...pipeline, object_attributes: { status: 'failed' } })).expect(
      400,
    );
    await deliver(JSON.stringify(job)).expect(400);
    const push = JSON.stringify({ object_kind: 'push', project: pipeline.project });
    await deliver(push, headers(push, 'Push Hook')).expect(204);
    expect(await total()).toBe(before);
  });

  it('deduplicates a retry and refuses a changed body under the same signed delivery ID', async () => {
    const before = await total();
    const id = randomUUID();
    const raw = JSON.stringify(pipeline);
    const first = await deliver(raw, headers(raw, 'Pipeline Hook', id)).expect(201);
    const retry = await deliver(
      raw,
      headers(raw, 'Pipeline Hook', id, Math.floor(Date.now() / 1000) + 30),
    ).expect(200);
    expect(retry.body).toMatchObject({ id: first.body.id, duplicate: true });
    const changed = JSON.stringify({
      ...pipeline,
      object_attributes: { ...pipeline.object_attributes, status: 'success' },
    });
    await deliver(changed, headers(changed, 'Pipeline Hook', id)).expect(409);
    expect(await total()).toBe(before + 1);
    const page = await events().expect(200);
    expect(page.body.items).toContainEqual(
      expect.objectContaining({ id: first.body.id, status: 'failed' }),
    );
  });

  it('prevents a delivery from moving to another local project after rebinding', async () => {
    const raw = JSON.stringify(pipeline);
    const signed = headers(raw);
    await deliver(raw, signed).expect(201);
    const other = await context.db.project.create({ data: { name: 'Second simulated binding' } });
    const rebound = await setup(undefined, {
      GITLAB_PROJECT_ID: String(gitlabProjectId),
      GITLAB_LOCAL_PROJECT_ID: other.id,
      GITLAB_WEBHOOK_SIGNING_TOKEN: signingToken,
    });
    try {
      const client = request(rebound.app.getHttpServer());
      await client.post(receiver).type('json').set(signed).send(raw).expect(409);
      const empty = await client.get('/api/v1/projects/' + other.id + '/gitlab/events').expect(200);
      expect(empty.body.total).toBe(0);
      await client.get('/api/v1/projects/' + projectId + '/gitlab/events').expect(404);
    } finally {
      await rebound.close();
    }
  });

  it('commits one event for concurrent retries but keeps distinct delivery IDs', async () => {
    const before = await total();
    const raw = JSON.stringify(pipeline);
    const signed = headers(raw);
    const responses = await Promise.all(Array.from({ length: 4 }, () => deliver(raw, signed)));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 200, 200, 201]);
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);
    expect(await total()).toBe(before + 1);
    await deliver(raw).expect(201);
    expect(await total()).toBe(before + 2);
  });

  it('maps job fields and paginates two status changes for one job without creating an incident', async () => {
    const ids = [];
    for (const status of ['running', 'failed']) {
      const raw = JSON.stringify({ ...job, build_status: status });
      const result = await deliver(raw, headers(raw, 'Job Hook')).expect(201);
      ids.push(result.body.id);
    }
    const pages = await Promise.all(
      [1, 2].map((page) => events().query({ kind: 'JOB', page, limit: 1 }).expect(200)),
    );
    for (const page of pages) {
      expect(page.body).toMatchObject({ limit: 1, total: 2 });
      expect(page.body.items).toMatchObject([
        {
          kind: 'JOB',
          pipelineId: '731',
          jobId: '946',
          jobName: 'integration',
          stage: 'test',
          ref: 'main',
          sha,
        },
      ]);
    }
    const items = pages.map((page) => page.body.items[0]);
    expect(items.map((item) => item.id).sort()).toEqual(ids.sort());
    expect(items.map((item) => item.status).sort()).toEqual(['failed', 'running']);
    await events().query({ kind: 'unknown' }).expect(400);
    await events().query({ limit: 101 }).expect(400);
    expect(await context.db.incident.count({ where: { projectId } })).toBe(0);
  });
});
