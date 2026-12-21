import { z } from 'zod';

const connectionUrl = (protocol: RegExp) =>
  z.url({ protocol }).refine((value) => Boolean(URL.parse(value)?.hostname));

const environment = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.string().regex(/^\d+$/).pipe(z.coerce.number<string>().int().min(1).max(65535)),
  BIND_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  DATABASE_URL: connectionUrl(/^postgres(ql)?$/).refine(
    (value) => (URL.parse(value)?.pathname.length ?? 0) > 1,
  ),
  REDIS_URL: connectionUrl(/^rediss?$/),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']),
  CORS_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine((value) => URL.parse(value)?.origin === value),
});

export function validateEnv(input: NodeJS.ProcessEnv) {
  const result = environment.safeParse(input);
  if (!result.success) {
    // Validation errors may contain input values. Only surface the setting names.
    const keys = new Set(result.error.issues.map((issue) => issue.path[0]));
    throw new Error('Invalid configuration for ' + [...keys].join(', '));
  }
  return result.data;
}

export class AppConfig {
  readonly values = validateEnv(process.env);
}
