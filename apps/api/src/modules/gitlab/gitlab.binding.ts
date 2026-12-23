import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AppConfig } from '../../config/environment';
import { DatabaseService } from '../../database/database.service';

export interface GitLabTarget {
  projectId: string;
  gitlabProjectId: number;
  baseUrl: string;
  accessToken?: string;
}

@Injectable()
export class GitLabBinding {
  constructor(
    private readonly config: AppConfig,
    private readonly db: DatabaseService,
  ) {}

  // The caller can select only the configured local project. Never derive
  // an origin, token or remote project ID from a webhook or a query string.
  async forProject(localId: string): Promise<GitLabTarget> {
    const {
      GITLAB_LOCAL_PROJECT_ID: projectId,
      GITLAB_PROJECT_ID: gitlabProjectId,
      GITLAB_BASE_URL: baseUrl,
      GITLAB_ACCESS_TOKEN: accessToken,
    } = this.config.values;
    if (!projectId || !gitlabProjectId) {
      throw new ServiceUnavailableException({
        code: 'GITLAB_DISABLED',
        message: 'GitLab integration is not configured',
      });
    }
    if (
      localId.toLowerCase() !== projectId ||
      !(await this.db.project.findUnique({
        where: { id: projectId },
        select: { id: true },
      }))
    ) {
      throw new NotFoundException({
        code: 'GITLAB_PROJECT_NOT_FOUND',
        message: 'Linked project not found',
      });
    }
    return { projectId, gitlabProjectId, baseUrl, accessToken };
  }
}
