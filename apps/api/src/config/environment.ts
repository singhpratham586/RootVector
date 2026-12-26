import { z } from 'zod';

const connectionUrl = (protocol: RegExp) =>
  z.url({ protocol }).refine((value) => Boolean(URL.parse(value)?.hostname));

// Compose supplies empty strings for unset optional settings.
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const accessToken = optional(
  z
    .string()
    .min(32)
    .max(128)
    .regex(/^[a-zA-Z0-9_+/-]{32,}={0,2}$/),
);
const signingToken = z
  .string()
  .max(100)
  .regex(/^whsec_[A-Za-z0-9+/]+={0,2}$/)
  .refine((value) => {
    const encoded = value.slice(6);
    const decoded = Buffer.from(encoded, 'base64');
    return (
      decoded.length >= 16 &&
      decoded.length <= 64 &&
      decoded.toString('base64').replace(/=+$/, '') === encoded.replace(/=+$/, '')
    );
  });

const environment = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    OPERATOR_TOKEN: accessToken,
    REVIEWER_TOKEN: accessToken,
    PORT: z.string().regex(/^\d+$/).pipe(z.coerce.number<string>().int().min(1).max(65535)),
    BIND_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
    DATABASE_URL: connectionUrl(/^postgres(ql)?$/).refine(
      (value) => (URL.parse(value)?.pathname.length ?? 0) > 1,
    ),
    REDIS_URL: connectionUrl(/^rediss?$/),
    CORRELATION_WORKER_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']),
    CORS_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .refine((value) => URL.parse(value)?.origin === value),
    GITLAB_BASE_URL: z
      .url({ protocol: /^https$/ })
      .max(270)
      .refine((value) => URL.parse(value)?.origin === value)
      .default('https://gitlab.com'),
    GITLAB_LOCAL_PROJECT_ID: optional(z.uuid().toLowerCase()),
    GITLAB_PROJECT_ID: optional(
      z
        .string()
        .regex(/^[1-9]\d{0,15}$/)
        .transform(Number)
        .pipe(z.int().positive()),
    ),
    GITLAB_ACCESS_TOKEN: optional(
      z
        .string()
        .min(1)
        .max(512)
        .regex(/^[!-~]+$/),
    ),
    GITLAB_WEBHOOK_SIGNING_TOKEN: optional(signingToken),
    GEMINI_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    GEMINI_API_KEY: optional(
      z
        .string()
        .min(20)
        .max(512)
        .regex(/^[A-Za-z0-9_.=-]+$/),
    ),
    GEMINI_MODEL: z
      .enum(['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'])
      .default('gemini-3.1-flash-lite'),
  })
  .superRefine((values, ctx) => {
    const { OPERATOR_TOKEN: operator, REVIEWER_TOKEN: reviewer } = values;
    if (values.NODE_ENV === 'production' || operator || reviewer) {
      if (!operator)
        ctx.addIssue({
          code: 'custom',
          path: ['OPERATOR_TOKEN'],
          message: 'Operator credential required',
        });
      if (!reviewer || reviewer === operator)
        ctx.addIssue({
          code: 'custom',
          path: ['REVIEWER_TOKEN'],
          message: 'Separate reviewer credential required',
        });
    }
    if (values.GEMINI_ENABLED && !values.GEMINI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['GEMINI_API_KEY'],
        message: 'Key required when enabled',
      });
    }
    const { GITLAB_LOCAL_PROJECT_ID: local, GITLAB_PROJECT_ID: remote } = values;
    if (local || remote || values.GITLAB_ACCESS_TOKEN || values.GITLAB_WEBHOOK_SIGNING_TOKEN) {
      if (!local)
        ctx.addIssue({
          code: 'custom',
          path: ['GITLAB_LOCAL_PROJECT_ID'],
          message: 'Local project required',
        });
      if (!remote)
        ctx.addIssue({
          code: 'custom',
          path: ['GITLAB_PROJECT_ID'],
          message: 'GitLab project required',
        });
    }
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
