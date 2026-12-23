import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  type RawBodyRequest,
  Req,
  Res,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeaders,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiPayloadTooLargeResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ErrorResponse } from '../../common/error-response';
import { ApiPage } from '../../common/pagination';
import { EventQuery, EventResponse, Receipt } from './gitlab-events.dto';
import { GitLabEventsService } from './gitlab-events.service';

@ApiTags('GitLab')
@ApiServiceUnavailableResponse({
  type: ErrorResponse,
  description: 'GitLab settings missing or storage unavailable',
})
@ApiNotFoundResponse({ type: ErrorResponse, description: 'Linked project not found' })
@ApiBadRequestResponse({ type: ErrorResponse })
@Controller()
export class GitLabEventsController {
  constructor(private readonly events: GitLabEventsService) {}

  @Post('webhooks/gitlab')
  @ApiOperation({ summary: 'Receive a GitLab pipeline or job event signed with Standard Webhooks' })
  @ApiHeaders([
    { name: 'X-Gitlab-Event', required: true, description: 'Pipeline Hook or Job Hook' },
    { name: 'webhook-id', required: true, description: 'Stable identifier for this delivery' },
    { name: 'webhook-timestamp', required: true, description: 'Unix timestamp in seconds' },
    {
      name: 'webhook-signature',
      required: true,
      description: 'Space-separated v1 signatures. Never submit the signing token.',
    },
  ])
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: true,
      description: 'Unmodified GitLab JSON payload',
    },
  })
  @ApiCreatedResponse({ type: Receipt, description: 'Stored event' })
  @ApiOkResponse({ type: Receipt, description: 'Previously accepted delivery' })
  @ApiNoContentResponse({ description: 'Ignored signed event type' })
  @ApiUnauthorizedResponse({
    type: ErrorResponse,
    description: 'Invalid, missing or stale signature',
  })
  @ApiForbiddenResponse({ type: ErrorResponse, description: 'Wrong GitLab project' })
  @ApiConflictResponse({ type: ErrorResponse, description: 'Delivery ID conflict' })
  @ApiPayloadTooLargeResponse({ type: ErrorResponse, description: 'Body exceeds 1 MiB' })
  @ApiUnsupportedMediaTypeResponse({
    type: ErrorResponse,
    description: 'Expected uncompressed JSON',
  })
  async receive(@Req() req: RawBodyRequest<Request>, @Res({ passthrough: true }) res: Response) {
    if (!req.is('application/json')) throw new UnsupportedMediaTypeException();
    const receipt = await this.events.receive(req.headers, req.rawBody, req.body);
    res.status(!receipt ? 204 : receipt.duplicate ? 200 : 201);
    return receipt;
  }

  @Get('projects/:id/gitlab/events')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List accepted GitLab observations in reverse receipt order' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiPage(EventResponse)
  list(@Param('id', ParseUUIDPipe) id: string, @Query() query: EventQuery) {
    return this.events.list(id, query);
  }
}
