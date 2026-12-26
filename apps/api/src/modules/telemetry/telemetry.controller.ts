import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { TelemetryService } from './telemetry.service';

@ApiTags('Health')
@Controller('metrics')
export class TelemetryController {
  constructor(private readonly telemetry: TelemetryService) {}

  @Get()
  @ApiOperation({ summary: 'Scrape HTTP and correlation metrics for this process' })
  @ApiProduces('text/plain')
  @ApiOkResponse({ schema: { type: 'string' } })
  metrics(@Req() request: Request, @Res() response: Response) {
    response.set('Cache-Control', 'no-store');
    this.telemetry.exporter.getMetricsRequestHandler(request, response);
  }
}
