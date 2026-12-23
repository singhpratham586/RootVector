import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiGatewayTimeoutResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiPropertyOptional,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { ErrorResponse } from '../../common/error-response';
import { PageQuery } from '../../common/pagination';
import { IfProvided } from '../../common/validation';
import { GitLabBinding } from './gitlab.binding';
import { GitLabClient } from './gitlab.client';

const statuses = ['failed', 'success', 'running', 'pending', 'canceled'];

export class GitLabListQuery extends PageQuery {
  @ApiPropertyOptional({ enum: statuses })
  @IfProvided()
  @IsIn(statuses)
  status?: string;
}

class GitLabProjectResponse {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() pathWithNamespace!: string;
  @ApiProperty({ type: String, nullable: true }) defaultBranch!: string | null;
}

class PipelineSummary {
  @ApiProperty() id!: number;
  @ApiProperty() status!: string;
  @ApiProperty({ type: String, nullable: true }) ref!: string | null;
  @ApiProperty() sha!: string;
  @ApiProperty() source!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

class JobSummary {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() stage!: string;
  @ApiProperty() status!: string;
  @ApiProperty() allowFailure!: boolean;
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) finishedAt!: string | null;
}

// GitLab can omit total counts. Report only what this request actually read.
class GitLabPage {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
}

class PipelinePage extends GitLabPage {
  @ApiProperty({ type: [PipelineSummary] }) items!: PipelineSummary[];
}

class JobPage extends GitLabPage {
  @ApiProperty({ type: [JobSummary] }) items!: JobSummary[];
}

@ApiTags('GitLab')
@ApiParam({ name: 'id', format: 'uuid', description: 'Local RootVector project ID' })
@ApiBadRequestResponse({
  type: ErrorResponse,
  description: 'Invalid project ID, pipeline ID or query',
})
@ApiNotFoundResponse({ type: ErrorResponse, description: 'Project or GitLab resource unavailable' })
@ApiBadGatewayResponse({
  type: ErrorResponse,
  description: 'GitLab denied access or returned an invalid response',
})
@ApiServiceUnavailableResponse({
  type: ErrorResponse,
  description: 'Dependency unavailable or GitLab rate limit reached',
})
@ApiGatewayTimeoutResponse({ type: ErrorResponse, description: 'GitLab did not respond in time' })
@Controller('projects/:id/gitlab')
export class GitLabRestController {
  constructor(
    private readonly binding: GitLabBinding,
    private readonly client: GitLabClient,
  ) {}

  @Get('project')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read the configured GitLab project' })
  @ApiOkResponse({ type: GitLabProjectResponse })
  async project(@Param('id', ParseUUIDPipe) id: string) {
    return this.client.project(await this.binding.forProject(id));
  }

  @Get('pipelines')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List GitLab pipelines, newest ID first' })
  @ApiOkResponse({ type: PipelinePage })
  async pipelines(@Param('id', ParseUUIDPipe) id: string, @Query() query: GitLabListQuery) {
    return this.client.pipelines(await this.binding.forProject(id), query);
  }

  @Get('pipelines/:pipelineId/jobs')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List jobs for a GitLab pipeline, excluding retried attempts' })
  @ApiParam({
    name: 'pipelineId',
    type: Number,
    description: 'GitLab pipeline ID, not its project-relative IID',
  })
  @ApiOkResponse({ type: JobPage })
  async jobs(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pipelineId') pipelineId: string,
    @Query() query: GitLabListQuery,
  ) {
    if (!/^[1-9]\d{0,15}$/.test(pipelineId) || !Number.isSafeInteger(Number(pipelineId))) {
      throw new BadRequestException();
    }
    return this.client.jobs(await this.binding.forProject(id), Number(pipelineId), query);
  }
}
