import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Logger } from 'pino';

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export function requestLogging(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const start = performance.now();
    const requestId = randomUUID();
    const incoming = req.get('x-correlation-id');
    const correlationId = incoming && uuid.test(incoming) ? incoming : requestId;
    res.locals.requestId = requestId;
    res.locals.correlationId = correlationId;
    res.set({ 'x-request-id': requestId, 'x-correlation-id': correlationId });
    res.once('close', () => {
      // Route templates omit free-form path parameters and the entire query string.
      const path = typeof req.route?.path === 'string' ? req.route.path : '[unmatched]';
      logger.info(
        {
          requestId,
          correlationId,
          method: req.method,
          path,
          status: res.writableFinished ? res.statusCode : null,
          aborted: !res.writableFinished,
          durationMs: Math.round((performance.now() - start) * 100) / 100,
        },
        'HTTP request',
      );
    });
    next();
  };
}
