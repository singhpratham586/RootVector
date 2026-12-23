import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import type { PageQuery } from '../../common/pagination';
import type { GitLabTarget } from './gitlab.binding';

const maxBytes = 2 * 1024 * 1024;
const id = z.int().positive();
const label = z.string().min(1).max(1024);
const timestamp = z.iso.datetime({ offset: true });
type ListQuery = PageQuery & { status?: string };

function upstreamError(status: number) {
  if (status === 404) {
    return new NotFoundException({
      code: 'GITLAB_NOT_FOUND',
      message: 'GitLab resource not found',
    });
  }
  if (status === 429) {
    return new ServiceUnavailableException({
      code: 'GITLAB_RATE_LIMITED',
      message: 'GitLab rate limit reached. Try again later.',
    });
  }
  if (status === 401 || status === 403) {
    return new BadGatewayException({
      code: 'GITLAB_ACCESS_DENIED',
      message: 'GitLab denied access to the configured integration',
    });
  }
  return new BadGatewayException({ code: 'GITLAB_UNAVAILABLE', message: 'GitLab request failed' });
}

function invalidResponse() {
  return new BadGatewayException({
    code: 'GITLAB_INVALID_RESPONSE',
    message: 'Invalid response from GitLab',
  });
}

// Count decoded bytes as they arrive. A compressed or chunked response can omit
// Content-Length or expand well beyond the advertised size.
async function readJson(response: Response): Promise<unknown> {
  if (!response.body) throw invalidResponse();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) throw invalidResponse();
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw invalidResponse();
  }
}

function pagination({ page, limit, status }: ListQuery, filter: 'status' | 'scope') {
  const params = new URLSearchParams({ page: String(page), per_page: String(limit) });
  if (status) params.set(filter, status);
  return params;
}

@Injectable()
export class GitLabClient {
  async project(target: GitLabTarget) {
    const project = await this.get(
      target,
      '',
      z.object({
        id: z.literal(target.gitlabProjectId),
        name: label,
        path_with_namespace: label,
        default_branch: label.nullish(),
      }),
    );
    return {
      id: project.id,
      name: project.name,
      pathWithNamespace: project.path_with_namespace,
      defaultBranch: project.default_branch ?? null,
    };
  }

  async pipelines(target: GitLabTarget, query: ListQuery) {
    const pipeline = z.object({
      id,
      project_id: z.literal(target.gitlabProjectId),
      status: label,
      ref: label.nullable(),
      sha: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i),
      source: label,
      updated_at: timestamp,
    });
    const rows = await this.get(
      target,
      '/pipelines',
      z.array(pipeline).max(query.limit),
      pagination(query, 'status'),
    );
    return {
      page: query.page,
      limit: query.limit,
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        ref: row.ref,
        sha: row.sha,
        source: row.source,
        updatedAt: row.updated_at,
      })),
    };
  }

  async jobs(target: GitLabTarget, pipelineId: number, query: ListQuery) {
    if (!id.safeParse(pipelineId).success) throw new BadRequestException();
    const job = z.object({
      id,
      pipeline: z.object({
        id: z.literal(pipelineId),
        project_id: z.literal(target.gitlabProjectId),
      }),
      name: label,
      stage: label,
      status: label,
      allow_failure: z.boolean(),
      failure_reason: label.nullish(),
      finished_at: timestamp.nullable(),
    });
    const rows = await this.get(
      target,
      `/pipelines/${pipelineId}/jobs`,
      z.array(job).max(query.limit),
      pagination(query, 'scope'),
    );
    return {
      page: query.page,
      limit: query.limit,
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        stage: row.stage,
        status: row.status,
        allowFailure: row.allow_failure,
        failureReason: row.failure_reason ?? null,
        finishedAt: row.finished_at,
      })),
    };
  }

  private async get<T>(
    target: GitLabTarget,
    path: string,
    schema: z.ZodType<T>,
    params?: URLSearchParams,
  ): Promise<T> {
    // Only server configuration can select the origin and project. Never follow
    // upstream links or redirects with a private token attached.
    const base = URL.parse(target.baseUrl);
    if (
      !base ||
      base.protocol !== 'https:' ||
      base.username ||
      base.password ||
      base.pathname !== '/' ||
      base.search ||
      base.hash ||
      !id.safeParse(target.gitlabProjectId).success
    ) {
      throw new ServiceUnavailableException({
        code: 'GITLAB_CONFIGURATION',
        message: 'Invalid GitLab configuration',
      });
    }
    const url = new URL(`/api/v4/projects/${target.gitlabProjectId}${path}`, base);
    if (params) url.search = params.toString();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (target.accessToken) headers['PRIVATE-TOKEN'] = target.accessToken;
    const signal = AbortSignal.timeout(5000);
    try {
      const response = await fetch(url, { method: 'GET', headers, redirect: 'error', signal });
      if (response.status !== 200) {
        await response.body?.cancel();
        throw upstreamError(response.status);
      }
      const data = await readJson(response);
      if (params && (!Array.isArray(data) || data.length > Number(params.get('per_page'))))
        throw invalidResponse();
      const result = schema.safeParse(data);
      if (!result.success) throw invalidResponse();
      return result.data;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new GatewayTimeoutException({
          code: 'GITLAB_TIMEOUT',
          message: 'GitLab request timed out',
        });
      }
      throw upstreamError(502);
    }
  }
}
