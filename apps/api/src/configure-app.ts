import { ValidationPipe } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { resolve } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { createLogger } from './common/logging';
import { requestLogging } from './common/middleware/request-logging';
import { AppConfig } from './config/environment';
import { TelemetryService } from './modules/telemetry/telemetry.service';
import { access } from './modules/access/access';

export function configureApp(
  app: NestExpressApplication,
  logger = createLogger(app.get(AppConfig).values.LOG_LEVEL),
) {
  app.setGlobalPrefix('api/v1');
  app.use(requestLogging(logger, app.get(TelemetryService)));
  // Preserve the signed bytes and bound JSON parsing even for large pipeline hooks.
  app.useBodyParser('json', { limit: '1mb', inflate: false });
  app.enableCors({
    origin: app.get(AppConfig).values.CORS_ORIGIN,
    exposedHeaders: ['x-request-id', 'x-correlation-id'],
  });
  app.use(access(app.get(AppConfig)));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Frame-Options', 'DENY');
    if (_req.path === '/' || _req.path === '/index.html')
      res.set(
        'Content-Security-Policy',
        "default-src 'self'; connect-src 'self' https://api.github.com https://gitlab.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; style-src 'self' 'unsafe-inline'",
      );
    next();
  });
  app.useStaticAssets(resolve(__dirname, '../../web/dist'), {
    index: 'index.html',
    dotfiles: 'deny',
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
      'Incident management, signed GitLab deliveries, evidence correlation and human review.',
    )
    .addBearerAuth()
    .setVersion('1.5')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, document));
  return logger;
}
