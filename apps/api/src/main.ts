import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { createLogger } from './common/logging';
import { configureApp } from './configure-app';
import { AppConfig, validateEnv } from './config/environment';
import { loadEnv } from './config/load-env';

async function bootstrap() {
  loadEnv();
  validateEnv(process.env);
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  const { PORT, BIND_HOST } = app.get(AppConfig).values;
  const logger = configureApp(app);
  app.enableShutdownHooks();
  await app.listen(PORT, BIND_HOST);
  logger.info({ port: PORT, host: BIND_HOST }, 'RootVector listening');
}

void bootstrap().catch((error: unknown) => {
  const invalid = error instanceof Error && error.message.startsWith('Invalid configuration for ');
  createLogger('error').fatal(invalid ? error.message : 'API startup failed');
  process.exitCode = 1;
});
