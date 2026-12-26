import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { Response } from 'express';
import { ErrorResponse } from '../../common/error-response';
import { ApiPage, PageQuery } from '../../common/pagination';
import { CorrelationStatus } from '../../generated/prisma/client';
import { scenarios, type Scenario } from '../simulations/scenarios';
import { CorrelationService } from './correlation.service';

class SimulationRequest {
  @ApiProperty({ enum: scenarios })
  @IsIn(scenarios)
  scenario!: Scenario;
}

class RunReceipt {
  @ApiProperty({ format: 'uuid' }) incidentId!: string;
  @ApiProperty({ format: 'uuid' }) runId!: string;
}

class CorrelationMatch {
  @ApiProperty() rule!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ type: [String] }) evidenceIds!: string[];
}

class Report {
  @ApiProperty({ type: [String] }) evidenceIds!: string[];
  @ApiProperty() collectedCount!: number;
  @ApiProperty() truncated!: boolean;
  @ApiProperty({ type: [CorrelationMatch] }) matches!: CorrelationMatch[];
}

class RunResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) incidentId!: string;
  @ApiProperty({ format: 'uuid' }) correlationId!: string;
  @ApiProperty({ enum: CorrelationStatus }) status!: CorrelationStatus;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) finishedAt!: Date | null;
  @ApiProperty({ type: Report, nullable: true }) report!: Report | null;
}

@ApiTags('Correlation')
@ApiParam({ name: 'id', format: 'uuid' })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiServiceUnavailableResponse({ type: ErrorResponse })
@Controller()
export class CorrelationController {
  constructor(private readonly runs: CorrelationService) {}

  @Post('projects/:id/simulations')
  @ApiOperation({
    summary: 'Create a simulated incident, observations and a pending correlation run',
  })
  @ApiCreatedResponse({ type: RunReceipt })
  @ApiForbiddenResponse({ type: ErrorResponse, description: 'Disabled in production' })
  simulate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SimulationRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.runs.simulate(id, body.scenario, res.locals.correlationId);
  }

  @Post('incidents/:id/correlations')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Collect and correlate evidence in the background, reusing any pending run',
  })
  @ApiAcceptedResponse({ type: RunReceipt })
  request(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    return this.runs.request(id, res.locals.correlationId);
  }

  @Get('incidents/:id/correlations')
  @ApiOperation({ summary: 'List correlation runs for one incident, newest first' })
  @ApiPage(RunResponse)
  list(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.runs.list(id, query);
  }

  @Get('incidents/:id/correlations/:runId')
  @ApiParam({ name: 'runId', format: 'uuid' })
  @ApiOperation({ summary: 'Inspect run status and the recorded evidence pairs' })
  @ApiOkResponse({ type: RunResponse })
  get(@Param('id', ParseUUIDPipe) id: string, @Param('runId', ParseUUIDPipe) runId: string) {
    return this.runs.get(id, runId);
  }
}
