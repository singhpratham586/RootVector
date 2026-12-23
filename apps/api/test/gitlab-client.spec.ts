import { randomUUID } from 'node:crypto';
import { GitLabClient } from '../src/modules/gitlab/gitlab.client';

const target = {
  projectId: randomUUID(),
  gitlabProjectId: 42,
  baseUrl: 'https://gitlab.example.org',
};
const query = { page: 3, limit: 10, status: 'failed' };
const pipeline = {
  id: 128,
  project_id: 42,
  ref: 'main',
  sha: 'f'.repeat(40),
  status: 'failed',
  source: 'push',
  updated_at: '2026-03-21T00:00:00.000Z',
};
const job = {
  id: 802,
  pipeline: { id: 128, project_id: 42 },
  name: 'integration',
  stage: 'test',
  status: 'failed',
  allow_failure: false,
  failure_reason: 'script_failure',
  finished_at: '2026-03-21T00:00:00.000Z',
};

describe('GitLab REST client', () => {
  const client = new GitLabClient();

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends a private token only to the configured origin and strips unrelated project fields', async () => {
    const accessToken = randomUUID();
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        id: 42,
        name: 'Payments',
        path_with_namespace: 'team/payments',
        default_branch: 'main',
        runners_token: accessToken,
        owner: { email: 'test@example.org' },
      }),
    );
    await expect(client.project({ ...target, accessToken })).resolves.toEqual({
      id: 42,
      name: 'Payments',
      pathWithNamespace: 'team/payments',
      defaultBranch: 'main',
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://gitlab.example.org/api/v4/projects/42',
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      headers: { 'PRIVATE-TOKEN': accessToken },
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });
  });

  it('projects pipelines without fetching links or depending on total-count headers', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json([{ ...pipeline, variables: [{ key: 'PRIVATE', value: randomUUID() }] }], {
        headers: { Link: '<https://unrelated.example.org>; rel="next"' },
      }),
    );
    await expect(client.pipelines(target, query)).resolves.toEqual({
      items: [
        {
          id: 128,
          status: 'failed',
          ref: 'main',
          sha: pipeline.sha,
          source: 'push',
          updatedAt: pipeline.updated_at,
        },
      ],
      page: 3,
      limit: 10,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://gitlab.example.org/api/v4/projects/42/pipelines?page=3&per_page=10&status=failed',
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty('PRIVATE-TOKEN');
  });

  it('maps the jobs filter to scope and omits trace, runner and user data', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json([
        {
          ...job,
          trace: randomUUID(),
          runner: { ip_address: '192.0.2.1' },
          user: { email: 'test@example.org' },
        },
      ]),
    );
    await expect(client.jobs(target, 128, query)).resolves.toEqual({
      page: 3,
      limit: 10,
      items: [
        {
          id: 802,
          name: 'integration',
          stage: 'test',
          status: 'failed',
          allowFailure: false,
          failureReason: 'script_failure',
          finishedAt: job.finished_at,
        },
      ],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://gitlab.example.org/api/v4/projects/42/pipelines/128/jobs?page=3&per_page=10&scope=failed',
    );
  });

  it('refuses to send credentials over HTTP or interpolate invalid pipeline IDs', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unreachable'));
    await expect(
      client.project({
        ...target,
        baseUrl: 'http://gitlab.example.org',
        accessToken: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 503 });
    await expect(client.jobs(target, Number.MAX_SAFE_INTEGER + 1, query)).rejects.toMatchObject({
      status: 400,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks upstream project and pipeline IDs before returning any data', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ id: 43, name: 'Other', path_with_namespace: 'elsewhere/other' }),
      )
      .mockResolvedValueOnce(Response.json([{ ...pipeline, project_id: 43 }]))
      .mockResolvedValueOnce(Response.json([job]));
    const denied = { status: 502, response: { code: 'GITLAB_INVALID_RESPONSE' } };
    await expect(client.project(target)).rejects.toMatchObject(denied);
    await expect(client.pipelines(target, query)).rejects.toMatchObject(denied);
    await expect(client.jobs(target, 129, query)).rejects.toMatchObject(denied);
  });

  it.each([
    [302, 502, 'GITLAB_UNAVAILABLE'],
    [401, 502, 'GITLAB_ACCESS_DENIED'],
    [403, 502, 'GITLAB_ACCESS_DENIED'],
    [404, 404, 'GITLAB_NOT_FOUND'],
    [429, 503, 'GITLAB_RATE_LIMITED'],
    [500, 502, 'GITLAB_UNAVAILABLE'],
  ] as const)('sanitizes HTTP %i without retrying', async (upstream, status, code) => {
    const marker = randomUUID();
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(marker, { status: upstream }));
    const result = client.project(target);
    await expect(result).rejects.toMatchObject({
      status,
      response: { code, message: expect.not.stringContaining(marker) },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('limits the decoded body even without a Content-Length header and rejects malformed JSON', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(' '.repeat(2 * 1024 * 1024) + '[]'))
      .mockResolvedValueOnce(new Response('{'));
    for (let i = 0; i < 2; i++) {
      await expect(client.pipelines(target, query)).rejects.toMatchObject({
        response: { code: 'GITLAB_INVALID_RESPONSE' },
      });
    }
  });

  it('maps network faults and timeouts without returning raw transport errors', async () => {
    const marker = randomUUID();
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error(marker))
      .mockRejectedValueOnce(Object.assign(new Error(marker), { name: 'TimeoutError' }));
    await expect(client.project(target)).rejects.toMatchObject({
      status: 502,
      response: { message: expect.not.stringContaining(marker) },
    });
    await expect(client.project(target)).rejects.toMatchObject({
      status: 504,
      response: { code: 'GITLAB_TIMEOUT', message: expect.not.stringContaining(marker) },
    });
  });
});
