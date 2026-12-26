import { Controller, Get, Header, Res } from '@nestjs/common';
import { ApiTags, ApiOkResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { AppConfig } from '../../config/environment';

@ApiTags('Access')
@Controller('session')
export class SessionController {
  constructor(private readonly config: AppConfig) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ description: 'Current credential role and feature availability' })
  session(@Res({ passthrough: true }) res: Response) {
    const role = res.locals.role;
    return {
      role,
      simulations:
        role !== 'guest' && role !== 'reviewer' && this.config.values.NODE_ENV !== 'production',
      investigations: role !== 'guest' && this.config.values.GEMINI_ENABLED,
    };
  }
}
