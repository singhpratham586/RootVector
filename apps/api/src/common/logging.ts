import pino, { type DestinationStream } from 'pino';

export function createLogger(level: string, stream: DestinationStream = process.stdout) {
  const sensitive = [
    'password',
    'authorization',
    'cookie',
    'apiKey',
    'token',
    'DATABASE_URL',
    'TEST_DATABASE_URL',
    'POSTGRES_PASSWORD',
    'REDIS_URL',
    'GITLAB_ACCESS_TOKEN',
    'GEMINI_API_KEY',
    'OPERATOR_TOKEN',
    'REVIEWER_TOKEN',
    'x-goog-api-key',
    'prompt',
    'modelOutput',
    'GITLAB_WEBHOOK_SIGNING_TOKEN',
    'accessToken',
    'signingToken',
    'rawBody',
    'webhook-signature',
    'private-token',
    'databaseUrl',
    'redisUrl',
    'headers',
    'body',
    'query',
    'payload',
    'stack',
    'err',
  ];
  return pino(
    {
      level,
      base: { service: 'rootvector-api' },
      // Pino normally promotes err.message to msg before field redaction.
      hooks: {
        logMethod(args, method) {
          const first = args[0];
          if (first instanceof Error) return method.call(this, 'Application error');
          if (first && typeof first === 'object' && 'err' in first) {
            const fields = { ...first };
            Reflect.deleteProperty(fields, 'err');
            args[0] = fields;
          }
          method.apply(this, args);
        },
      },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: sensitive.flatMap((field) => [field, '*.' + field]), remove: true },
    },
    stream,
  );
}
