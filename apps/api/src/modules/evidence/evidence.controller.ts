import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponse } from '../../common/error-response';
import { ApiPage, PageQuery } from '../../common/pagination';
import { CreateEvidenceDto, EvidenceResponse } from './evidence.dto';
import { EvidenceService } from './evidence.service';

@ApiTags('Evidence')
@ApiParam({ name: 'id', format: 'uuid', description: 'Incident ID' })
@ApiBadRequestResponse({ type: ErrorResponse, description: 'Invalid input' })
@ApiNotFoundResponse({ type: ErrorResponse, description: 'Unknown incident' })
@ApiServiceUnavailableResponse({ type: ErrorResponse, description: 'Database unavailable' })
@Controller('incidents/:id/evidence')
export class EvidenceController {
  constructor(private readonly evidence: EvidenceService) {}

  @Post()
  @ApiOperation({ summary: 'Attach an observation to an incident' })
  @ApiCreatedResponse({ type: EvidenceResponse })
  create(@Param('id', ParseUUIDPipe) id: string, @Body() body: CreateEvidenceDto) {
    return this.evidence.create(id, body);
  }

  @Get()
  @ApiOperation({ summary: 'List evidence by observation time, newest first' })
  @ApiPage(EvidenceResponse)
  list(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.evidence.list(id, query);
  }
}
