import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { createLogger } from './common/logging';
import { requestLogging } from './common/middleware/request-logging';
import { AppConfig } from './config/environment';

export function configureApp(
  app: NestExpressApplication,
  logger = createLogger(app.get(AppConfig).values.LOG_LEVEL),
) {
  app.setGlobalPrefix('api/v1');
  app.use(requestLogging(logger));
  // Preserve the signed bytes and bound JSON parsing even for large pipeline hooks.
  app.useBodyParser('json', { limit: '1mb', inflate: false });
  app.enableCors({
    origin: app.get(AppConfig).values.CORS_ORIGIN,
    exposedHeaders: ['x-request-id', 'x-correlation-id'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      validationError: { target: false, value: false },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter(logger));
  const document = new DocumentBuilder()
    .setTitle('RootVector')
    .setDescription(
      'Local incident management and GitLab reads. Only the webhook requires a signature.',
    )
    .setVersion('1.1')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document));
  return logger;
}
