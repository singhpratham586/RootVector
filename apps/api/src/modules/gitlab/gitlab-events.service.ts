import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { pageOf, windowFor } from '../../common/pagination';
import { AppConfig } from '../../config/environment';
import { DatabaseService } from '../../database/database.service';
import type { EventQuery, Receipt } from './gitlab-events.dto';
import { GitLabBinding } from './gitlab.binding';
import { parseEvent, verifyDelivery } from './webhook';

@Injectable()
export class GitLabEventsService {
  constructor(
    private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly binding: GitLabBinding,
  ) {}

  async receive(
    headers: IncomingHttpHeaders,
    rawBody: Buffer | undefined,
    body: unknown,
  ): Promise<Receipt | null> {
    const {
      GITLAB_WEBHOOK_SIGNING_TOKEN: token,
      GITLAB_LOCAL_PROJECT_ID: projectId,
      GITLAB_PROJECT_ID: gitlabProjectId,
    } = this.config.values;
    if (!token || !projectId || !gitlabProjectId) {
      throw new ServiceUnavailableException({
        code: 'GITLAB_WEBHOOK_DISABLED',
        message: 'Webhook receiver is not configured',
      });
    }
    if (!rawBody) throw new BadRequestException();
    const { deliveryId, signedAt } = verifyDelivery(headers, rawBody, token);
    const header = headers['x-gitlab-event'];
    const event = parseEvent(typeof header === 'string' ? header : undefined, body);
    if (!event) return null;
    if (event.gitlabProjectId !== gitlabProjectId) {
      throw new ForbiddenException({
        code: 'GITLAB_PROJECT_MISMATCH',
        message: 'Unexpected webhook project',
      });
    }
    const { baseUrl: gitlabOrigin } = await this.binding.forProject(projectId);
    const payloadDigest = createHash('sha256').update(rawBody).digest();
    const delivery = { gitlabOrigin, gitlabProjectId, deliveryId };

    // PostgreSQL arbitrates concurrent inserts. An unsuccessful insert waits for
    // the winner to commit before the next statement reads the immutable row.
    const [created] = await this.db.gitLabEvent.createManyAndReturn({
      data: [{ ...event, ...delivery, projectId, payloadDigest, signedAt }],
      skipDuplicates: true,
      select: { id: true },
    });
    if (created) return { id: created.id, duplicate: false };
    const existing = await this.db.gitLabEvent.findUniqueOrThrow({
      where: { delivery },
      select: { id: true, projectId: true, payloadDigest: true },
    });
    if (existing.projectId !== projectId || !payloadDigest.equals(existing.payloadDigest)) {
      throw new ConflictException({
        code: 'GITLAB_DELIVERY_CONFLICT',
        message: 'Delivery ID already used for another payload or project',
      });
    }
    return { id: existing.id, duplicate: true };
  }

  async list(id: string, query: EventQuery) {
    const { projectId, gitlabProjectId, baseUrl: gitlabOrigin } = await this.binding.forProject(id);
    const where = { projectId, gitlabOrigin, gitlabProjectId, kind: query.kind };
    const [rows, total] = await this.db.$transaction(
      [
        this.db.gitLabEvent.findMany({
          where,
          ...windowFor(query),
          orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            kind: true,
            pipelineId: true,
            jobId: true,
            jobName: true,
            stage: true,
            status: true,
            ref: true,
            sha: true,
            signedAt: true,
            receivedAt: true,
          },
        }),
        this.db.gitLabEvent.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return pageOf(
      query,
      rows.map((row) => ({
        ...row,
        pipelineId: String(row.pipelineId),
        jobId: row.jobId?.toString() ?? null,
      })),
      total,
    );
  }
}
