import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiPropertyOptional,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import type { Response } from 'express';
import { ErrorResponse } from '../../common/error-response';
import { ApiPage, PageQuery } from '../../common/pagination';
import { IfProvided } from '../../common/validation';
import { ReviewStatus } from '../../generated/prisma/client';
import { requireOperator, requireReviewer } from '../access/access';
import { RecommendationsService } from './recommendations.service';

const decisions = ['APPROVED', 'REJECTED'] as const;
const plainText = /^(?=.*\S)[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/u;

export class ProposeRecommendation {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  correlationRunId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Completed investigation for this run' })
  @IfProvided()
  @IsUUID()
  investigationId?: string;

  @ApiProperty({
    maxLength: 1000,
    example: 'Compare pool limits and query duration before changing capacity.',
  })
  @IsString()
  @Matches(plainText)
  @MaxLength(1000)
  proposal!: string;

  @ApiProperty({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    minItems: 1,
    maxItems: 6,
    uniqueItems: true,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  evidenceIds!: string[];
}

export class ReviewRecommendation {
  @ApiProperty({ enum: decisions })
  @IsIn(decisions)
  decision!: (typeof decisions)[number];

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Matches(plainText)
  @MaxLength(500)
  reason!: string;
}

class RecommendationResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) correlationRunId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) investigationId!: string | null;
  @ApiProperty() proposal!: string;
  @ApiProperty({ type: [String] }) evidenceIds!: string[];
  @ApiProperty() proposedBy!: string;
  @ApiProperty({ enum: ReviewStatus }) status!: ReviewStatus;
  @ApiProperty({ type: String, nullable: true }) reviewedBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) reviewedAt!: Date | null;
}

@ApiTags('Recommendations')
@ApiParam({ name: 'id', format: 'uuid' })
@ApiBadRequestResponse({ type: ErrorResponse })
@ApiNotFoundResponse({ type: ErrorResponse })
@ApiServiceUnavailableResponse({ type: ErrorResponse })
@Controller()
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @Post('incidents/:id/recommendations')
  @ApiOperation({
    summary: 'Propose a human-authored recommendation backed by a completed correlation run',
  })
  @ApiBearerAuth()
  @ApiCreatedResponse({ type: RecommendationResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  @ApiForbiddenResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Run or investigation incomplete' })
  propose(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ProposeRecommendation,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.recommendations.propose(id, input, requireOperator(res));
  }

  @Get('incidents/:id/recommendations')
  @Header('Cache-Control', 'no-store')
  @ApiBearerAuth()
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  @ApiOperation({ summary: 'List recommendations and decisions for an incident, newest first' })
  @ApiPage(RecommendationResponse)
  list(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQuery) {
    return this.recommendations.list(id, query);
  }

  @Post('recommendations/:id/review')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Record a separate reviewer’s final decision without executing the proposal',
  })
  @ApiBearerAuth()
  @ApiOkResponse({ type: RecommendationResponse })
  @ApiUnauthorizedResponse({ type: ErrorResponse })
  @ApiForbiddenResponse({ type: ErrorResponse })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Already reviewed' })
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ReviewRecommendation,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.recommendations.review(id, input, requireReviewer(res));
  }
}
