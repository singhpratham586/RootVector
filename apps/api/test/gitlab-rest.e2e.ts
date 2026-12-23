import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { setup } from './support';

describe('GitLab project binding over HTTP', () => {
  const local = randomUUID();
  const accessToken = randomUUID();
  const base = '/api/v1/projects/' + local + '/gitlab';
  let context: Awaited<ReturnType<typeof setup>>;
  const api = () => request(context.app.getHttpServer());

  beforeAll(async () => {
    context = await setup(undefined, {
      GITLAB_BASE_URL: 'https://gitlab.example',
      GITLAB_LOCAL_PROJECT_ID: local,
      GITLAB_PROJECT_ID: '278964',
      GITLAB_ACCESS_TOKEN: accessToken,
    });
    await context.db.project.create({ data: { id: local, name: 'REST binding test' } });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });
  afterAll(async () => {
    await context?.close();
  });

  it('checks local scope, pipeline IDs and filters before calling GitLab', async () => {
    const upstream = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected fetch'));
    await api()
      .get('/api/v1/projects/' + randomUUID() + '/gitlab/project')
      .expect(404);
    for (const path of [
      '/pipelines?status=all',
      '/pipelines?project_id=2',
      '/pipelines?page=1&page=2',
      '/pipelines/0/jobs',
      '/pipelines/9007199254740992/jobs',
      '/pipelines/1e3/jobs',
      '/pipelines/72/jobs?limit=101',
    ]) {
      await api()
        .get(base + path)
        .expect(400);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it('passes only approved filters and omits upstream secrets and totals', async () => {
    const upstream = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          id: 278964,
          name: 'Example',
          path_with_namespace: 'team/example',
          secret: accessToken,
        }),
      )
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([]));
    const project = await api()
      .get(base + '/project')
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(project.body).toEqual({
      id: 278964,
      name: 'Example',
      pathWithNamespace: 'team/example',
      defaultBranch: null,
    });
    await api()
      .get(base + '/pipelines?status=failed')
      .expect(200, { page: 1, limit: 20, items: [] });
    await api()
      .get(base + '/pipelines/72/jobs?page=2&limit=3&status=running')
      .expect(200, { page: 2, limit: 3, items: [] });
    const target = 'https://gitlab.example/api/v4/projects/278964';
    expect(upstream.mock.calls.map(([url]) => String(url))).toEqual([
      target,
      target + '/pipelines?page=1&per_page=20&status=failed',
      target + '/pipelines/72/jobs?page=2&per_page=3&scope=running',
    ]);
    expect(context.log.join('')).not.toContain(accessToken);
  });

  it('returns a sanitized dependency error when access is denied', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(accessToken, { status: 403 }));
    const denied = await api()
      .get(base + '/project')
      .expect(502);
    expect(denied.body.code).toBe('GITLAB_ACCESS_DENIED');
    expect(denied.text + context.log.join('')).not.toContain(accessToken);
  });

  it('disables reads without a mapping', async () => {
    const disabled = await setup();
    try {
      const response = await request(disabled.app.getHttpServer())
        .get(base + '/project')
        .expect(503);
      expect(response.body.code).toBe('GITLAB_DISABLED');
    } finally {
      await disabled.close();
    }
  });
});
