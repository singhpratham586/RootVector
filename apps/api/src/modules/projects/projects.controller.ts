import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponse } from '../../common/error-response';
import { ApiPage, PageQuery } from '../../common/pagination';
import { CreateProjectDto, ProjectResponse } from './projects.dto';
import { ProjectsService } from './projects.service';

@ApiTags('Projects')
@ApiBadRequestResponse({ type: ErrorResponse, description: 'Invalid input' })
@ApiServiceUnavailableResponse({ type: ErrorResponse, description: 'Database unavailable' })
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Post()
  @ApiOperation({ summary: 'Register a project' })
  @ApiCreatedResponse({ type: ProjectResponse })
  create(@Body() body: CreateProjectDto) {
    return this.projects.create(body);
  }

  @Get()
  @ApiOperation({ summary: 'List projects, newest first' })
  @ApiPage(ProjectResponse)
  list(@Query() query: PageQuery) {
    return this.projects.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one project' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ProjectResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'Unknown project' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.get(id);
  }
}
