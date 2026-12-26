import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ErrorResponse } from '../../common/error-response';
import { DatabaseService } from '../../database/database.service';
import { RedisService } from './redis.service';

async function available(probe: Promise<void>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      probe.then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 2500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Check whether the HTTP process is responding' })
  @ApiOkResponse({ schema: { example: { status: 'ok' } } })
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({
    summary: 'Check the incident, event, correlation and investigation tables alongside Redis PING',
  })
  @ApiOkResponse({ schema: { example: { status: 'ready', postgres: 'up', redis: 'up' } } })
  @ApiServiceUnavailableResponse({
    type: ErrorResponse,
    description: 'One or more dependencies are unavailable',
  })
  async ready() {
    const [postgres, redis] = await Promise.all([
      available(this.database.ping()),
      available(this.redis.ping()),
    ]);
    if (!postgres || !redis) {
      const missing = [!postgres && 'PostgreSQL', !redis && 'Redis'].filter(Boolean).join(', ');
      throw new ServiceUnavailableException({
        code: 'DEPENDENCY_UNAVAILABLE',
        message: 'Unavailable dependencies: ' + missing,
      });
    }
    return { status: 'ready', postgres: 'up', redis: 'up' };
  }
}
