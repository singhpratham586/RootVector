import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module';
import { createLogger } from '../src/common/logging';
import { AppConfig, validateEnv } from '../src/config/environment';
import { configureApp } from '../src/configure-app';
import { DatabaseService } from '../src/database/database.service';
import { testDatabase } from './test-database';

export async function setup(unavailablePort?: number, overrides: NodeJS.ProcessEnv = {}) {
  const url = testDatabase();
  if (unavailablePort) url.port = String(unavailablePort);
  const values = validateEnv({
    ...process.env,
    OPERATOR_TOKEN: undefined,
    REVIEWER_TOKEN: undefined,
    CORRELATION_WORKER_ENABLED: 'false',
    GEMINI_ENABLED: 'false',
    GEMINI_API_KEY: undefined,
    GEMINI_MODEL: undefined,
    GITLAB_BASE_URL: undefined,
    GITLAB_LOCAL_PROJECT_ID: undefined,
    GITLAB_PROJECT_ID: undefined,
    GITLAB_ACCESS_TOKEN: undefined,
    GITLAB_WEBHOOK_SIGNING_TOKEN: undefined,
    ...overrides,
    NODE_ENV: 'test',
    DATABASE_URL: url.href,
    REDIS_URL: unavailablePort ? 'redis://127.0.0.1:' + unavailablePort : process.env.REDIS_URL,
  });
  const log: string[] = [];
  if (values.CORRELATION_WORKER_ENABLED) {
    const redis = new URL(values.REDIS_URL);
    if (!['127.0.0.1', 'localhost'].includes(redis.hostname) || redis.search || redis.hash) {
      throw new Error('Queue tests require a local Redis instance without URL options');
    }
    redis.pathname = '/15';
    values.REDIS_URL = redis.href;
  }
  const logger = createLogger('info', { write: (line: string) => log.push(line) });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AppConfig)
    .useValue({ values })
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
    rawBody: true,
  });
  configureApp(app, logger);
  await app.init();
  return { app, db: app.get(DatabaseService), log, close: () => app.close() };
}
