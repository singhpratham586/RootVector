import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { createLogger } from './common/logging';
import { requestLogging } from './common/middleware/request-logging';
import { AppConfig } from './config/environment';

export function configureApp(
  app: INestApplication,
  logger = createLogger(app.get(AppConfig).values.LOG_LEVEL),
) {
  app.setGlobalPrefix('api/v1');
  app.use(requestLogging(logger));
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
    .setDescription('Local incident management. Unauthenticated development API.')
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document));
  return logger;
}
