import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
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
import {
  AuditResponse,
  ChangeStatusDto,
  CreateIncidentDto,
  IncidentQuery,
  IncidentResponse,
} from './incidents.dto';
import { IncidentsService } from './incidents.service';

@ApiTags('Incidents')
@ApiBadRequestResponse({ type: ErrorResponse, description: 'Invalid input' })
@ApiServiceUnavailableResponse({ type: ErrorResponse, description: 'Database unavailable' })
@Controller('incidents')
export class IncidentsController {
  constructor(private readonly incidents: IncidentsService) {}

  @Post()
  @ApiOperation({ summary: 'Record a manually detected incident' })
  @ApiCreatedResponse({ type: IncidentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'Unknown project' })
  create(@Body() body: CreateIncidentDto) {
    return this.incidents.create(body);
  }

  @Get()
  @ApiOperation({ summary: 'Filter and sort incidents by detection time' })
  @ApiPage(IncidentResponse)
  list(@Query() query: IncidentQuery) {
    return this.incidents.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one incident' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: IncidentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'Unknown incident' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.incidents.get(id);
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: 'Move an incident to the next permitted state',
    description:
      'DETECTED → INVESTIGATING → AWAITING_REVIEW → RESOLVED → CLOSED. AWAITING_REVIEW can also return to INVESTIGATING.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: IncidentResponse })
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'Unknown incident' })
  @ApiConflictResponse({
    type: ErrorResponse,
    description: 'Invalid transition or concurrent update',
  })
  changeStatus(@Param('id', ParseUUIDPipe) id: string, @Body() body: ChangeStatusDto) {
    return this.incidents.changeStatus(id, body.status);
  }

  @Get(':id/audit')
  @ApiOperation({ summary: 'Read the incident audit trail, oldest first' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiPage(AuditResponse)
  @ApiNotFoundResponse({ type: ErrorResponse, description: 'Unknown incident' })
  audit(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.incidents.audit(id, query);
  }
}
