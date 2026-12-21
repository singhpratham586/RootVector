import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { createLogger } from '../src/common/logging';
import { AppConfig, validateEnv } from '../src/config/environment';
import { configureApp } from '../src/configure-app';
import { DatabaseService } from '../src/database/database.service';
import { testDatabase } from './test-database';

export async function setup(unavailablePort?: number) {
  const url = testDatabase();
  if (unavailablePort) url.port = String(unavailablePort);
  const values = validateEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: url.href,
    REDIS_URL: unavailablePort ? 'redis://127.0.0.1:' + unavailablePort : process.env.REDIS_URL,
  });
  const log: string[] = [];
  const logger = createLogger('info', { write: (line: string) => log.push(line) });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AppConfig)
    .useValue({ values })
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app, logger);
  await app.init();
  return { app, db: app.get(DatabaseService), log, close: () => app.close() };
}
