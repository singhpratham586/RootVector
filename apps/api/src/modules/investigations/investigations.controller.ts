import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import type { Response } from 'express';
import { ErrorResponse } from '../../common/error-response';
import { ApiPage, PageQuery } from '../../common/pagination';
import { InvestigationStatus } from '../../generated/prisma/client';
import { InvestigationsService } from './investigations.service';

class InvestigationRequest {
  @ApiProperty({ format: 'uuid' }) @IsUUID() correlationRunId!: string;
}

class Observation {
  @ApiProperty({ example: 'E1' }) ref!: string;
  @ApiProperty({ example: 'METRIC' }) type!: string;
  @ApiProperty() offsetSeconds!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: { oneOf: [{ type: 'string' }, { type: 'number' }] },
  })
  facts!: Record<string, string | number>;
}

class Pair {
  @ApiProperty() rule!: string;
  @ApiProperty({ type: [String] }) refs!: string[];
}

class InputSnapshot {
  @ApiProperty({ type: [Observation], maxItems: 12 }) observations!: Observation[];
  @ApiProperty({ type: [Pair] }) matches!: Pair[];
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string', format: 'uuid' },
    description: 'Local mapping, never sent to the model',
  })
  references!: Record<string, string>;
  @ApiProperty() omitted!: number;
  @ApiProperty() truncated!: boolean;
}

class Preview {
  @ApiProperty() model!: string;
  @ApiProperty() eligible!: boolean;
  @ApiProperty() providerEnabled!: boolean;
  @ApiProperty() context!: InputSnapshot;
}

class Hypothesis {
  @ApiProperty() hypothesis!: string;
  @ApiProperty() rationale!: string;
  @ApiProperty({ type: [String] }) evidenceIds!: string[];
  @ApiProperty({
    minimum: 0,
    maximum: 100,
    description: 'Citation coverage calculated by RootVector',
  })
  evidenceScore!: number;
}

class Findings {
  @ApiProperty({ type: [Hypothesis], maxItems: 3 }) hypotheses!: Hypothesis[];
  @ApiProperty({ type: [String], maxItems: 4 }) missingEvidence!: string[];
}

class InvestigationSummary {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) correlationRunId!: string;
  @ApiProperty({ format: 'uuid' }) correlationId!: string;
  @ApiProperty({ enum: InvestigationStatus }) status!: InvestigationStatus;
  @ApiProperty({ type: String, nullable: true }) model!: string | null;
  @ApiProperty() policyVersion!: number;
  @ApiProperty({ type: String, nullable: true }) failureCode!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) finishedAt!: Date | null;
}

class InvestigationResponse extends InvestigationSummary {
  @ApiProperty() context!: InputSnapshot;
  @ApiProperty({ type: Findings, nullable: true }) result!: Findings | null;
}

@ApiTags('Investigations')
@ApiParam({ name: 'id', format: 'uuid' })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiServiceUnavailableResponse({ type: ErrorResponse })
@Controller('incidents/:id')
export class InvestigationsController {
  constructor(private readonly service: InvestigationsService) {}

  @Get('correlations/:runId/investigation-preview')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Preview selected observations locally without calling Gemini' })
  @ApiParam({ name: 'runId', format: 'uuid' })
  @ApiOkResponse({ type: Preview })
  @ApiConflictResponse({ type: ErrorResponse, description: 'A completed correlation is required' })
  preview(@Param('id', ParseUUIDPipe) id: string, @Param('runId', ParseUUIDPipe) runId: string) {
    return this.service.preview(id, runId);
  }

  @Post('investigations')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Request one advisory investigation of a completed correlation report',
    description:
      'When enabled, eligible reports send selected structured observations to Gemini. Inspect status for abstention or provider failure.',
  })
  @ApiCreatedResponse({
    type: InvestigationResponse,
    description: 'Created an investigation record, including any provider failure',
  })
  @ApiOkResponse({ type: InvestigationResponse, description: 'Returned an existing outcome' })
  @ApiAcceptedResponse({ type: InvestigationResponse, description: 'Already in progress' })
  @ApiConflictResponse({ type: ErrorResponse })
  async investigate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: InvestigationRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { created, record } = await this.service.investigate(
      id,
      body.correlationRunId,
      res.locals.correlationId,
    );
    res.status(created ? 201 : record.status === 'RUNNING' ? 202 : 200);
    return record;
  }

  @Get('investigations')
  @Header('Cache-Control', 'no-store')
  @ApiPage(InvestigationSummary)
  @ApiOperation({ summary: 'List investigation summaries, newest first' })
  list(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.service.list(id, query);
  }

  @Get('investigations/:investigationId')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'investigationId', format: 'uuid' })
  @ApiOkResponse({ type: InvestigationResponse })
  @ApiOperation({ summary: 'Inspect the saved input, hypotheses and supporting evidence IDs' })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('investigationId', ParseUUIDPipe) investigationId: string,
  ) {
    return this.service.get(id, investigationId);
  }
}
