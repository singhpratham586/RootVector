import { randomBytes } from 'node:crypto';
import { createLogger } from '../src/common/logging';
import { validateEnv } from '../src/config/environment';
import { IncidentStatus } from '../src/generated/prisma/client';
import { canTransition } from '../src/modules/incidents/lifecycle';

const env = {
  NODE_ENV: 'test',
  PORT: '3000',
  LOG_LEVEL: 'info',
  REDIS_URL: 'redis://localhost:6379',
  DATABASE_URL: 'postgresql://localhost/rootvector_test',
  CORS_ORIGIN: 'http://localhost:5173',
};

it('defaults to loopback and parses the port', () => {
  expect(validateEnv(env)).toMatchObject({ BIND_HOST: '127.0.0.1', PORT: 3000 });
});

it.each([
  { PORT: '65536' },
  { PORT: '0' },
  { PORT: '0xff' },
  { NODE_ENV: 'prod' },
  { LOG_LEVEL: 'any' },
  { CORS_ORIGIN: '*' },
  { CORS_ORIGIN: 'https://example.org/path' },
  { BIND_HOST: '192.0.2.1' },
  { CORRELATION_WORKER_ENABLED: 'yes' },
  { GEMINI_ENABLED: 'yes' },
  { GEMINI_ENABLED: 'true' },
  { GEMINI_MODEL: '../other-model' },
  { GEMINI_API_KEY: 'bad\nheader' },
  { DATABASE_URL: 'https://localhost/db' },
  { DATABASE_URL: 'postgresql://localhost' },
  { REDIS_URL: 'http://localhost' },
  { REDIS_URL: undefined },
  { REDIS_URL: 'not-a-url' },
  { DATABASE_URL: '' },
])('refuses invalid configuration %j', (entry) => {
  expect(() => validateEnv({ ...env, ...entry })).toThrow('Invalid configuration');
});

it('does not expose connection strings in startup errors', () => {
  expect(() => validateEnv({ ...env, DATABASE_URL: 'hidden-value' })).toThrow(
    /^Invalid configuration for DATABASE_URL$/,
  );
});

describe('operator and reviewer credentials', () => {
  const operator = randomBytes(24).toString('base64url');
  const reviewer = randomBytes(24).toString('base64url');
  const production = { ...env, NODE_ENV: 'production' };

  it.each([
    [undefined, undefined, 'OPERATOR_TOKEN, REVIEWER_TOKEN'],
    [operator, undefined, 'REVIEWER_TOKEN'],
    [undefined, reviewer, 'OPERATOR_TOKEN'],
    [operator, operator, 'REVIEWER_TOKEN'],
    [operator.slice(0, 31), reviewer, 'OPERATOR_TOKEN'],
    [operator, reviewer.slice(0, 31), 'REVIEWER_TOKEN'],
    [operator, reviewer + ' ', 'REVIEWER_TOKEN'],
  ] as const)(
    'rejects invalid production credentials without revealing values (case %#)',
    (op, review, fields) => {
      expect(() =>
        validateEnv({ ...production, OPERATOR_TOKEN: op, REVIEWER_TOKEN: review }),
      ).toThrow(new Error('Invalid configuration for ' + fields));
    },
  );

  it('accepts two distinct production credentials at the minimum length', () => {
    const pair = { OPERATOR_TOKEN: operator, REVIEWER_TOKEN: reviewer };
    expect(validateEnv({ ...production, ...pair })).toMatchObject(pair);
  });

  it('accepts platform-generated base64 bearer values', () => {
    const pair = {
      OPERATOR_TOKEN: Buffer.alloc(32, 255).toString('base64'),
      REVIEWER_TOKEN: Buffer.alloc(32, 251).toString('base64'),
    };
    expect(validateEnv({ ...production, ...pair })).toMatchObject(pair);
  });

  it('allows development without credentials but rejects a partial pair', () => {
    const development = { ...env, NODE_ENV: 'development' };
    const local = validateEnv({ ...development, OPERATOR_TOKEN: '', REVIEWER_TOKEN: '' });
    expect(local.OPERATOR_TOKEN).toBeUndefined();
    expect(local.REVIEWER_TOKEN).toBeUndefined();
    expect(() => validateEnv({ ...development, OPERATOR_TOKEN: operator })).toThrow(
      /^Invalid configuration for REVIEWER_TOKEN$/,
    );
  });
});

const mapping = {
  GITLAB_LOCAL_PROJECT_ID: 'ff490692-7aea-4c49-9a19-57eb0c38b7cb',
  GITLAB_PROJECT_ID: '278964',
};

it('accepts empty GitLab options from Compose and a read-only public mapping', () => {
  const values = validateEnv({
    ...env,
    ...mapping,
    GITLAB_ACCESS_TOKEN: '',
    GITLAB_WEBHOOK_SIGNING_TOKEN: '',
  });
  expect(values.GITLAB_BASE_URL).toBe('https://gitlab.com');
  expect(values.GITLAB_PROJECT_ID).toBe(278964);
  expect(values.GITLAB_ACCESS_TOKEN).toBeUndefined();
  expect(values.GITLAB_WEBHOOK_SIGNING_TOKEN).toBeUndefined();
});

it.each([
  { GITLAB_BASE_URL: 'http://gitlab.example' },
  { GITLAB_BASE_URL: 'https://gitlab.example/api' },
  { GITLAB_BASE_URL: 'https://name@gitlab.example' },
  { GITLAB_PROJECT_ID: '9007199254740992' },
  { GITLAB_PROJECT_ID: '' },
  { GITLAB_LOCAL_PROJECT_ID: '' },
  { GITLAB_ACCESS_TOKEN: 'invalid\nvalue' },
  { GITLAB_WEBHOOK_SIGNING_TOKEN: 'whsec_AA==' },
])('rejects invalid GitLab settings without printing the values (case %#)', (entry) => {
  expect(() => validateEnv({ ...env, ...mapping, ...entry })).toThrow(
    /^Invalid configuration for GITLAB_[A-Z_]+$/,
  );
});

it('allows exactly the five lifecycle edges including a return from review', () => {
  const allowed = [
    'DETECTED-INVESTIGATING',
    'INVESTIGATING-AWAITING_REVIEW',
    'AWAITING_REVIEW-INVESTIGATING',
    'AWAITING_REVIEW-RESOLVED',
    'RESOLVED-CLOSED',
  ];
  for (const from of Object.values(IncidentStatus)) {
    for (const to of Object.values(IncidentStatus)) {
      expect(canTransition(from, to)).toBe(allowed.includes(from + '-' + to));
    }
  }
});

it('redacts sensitive fields even if added to a structured event', () => {
  const output: string[] = [];
  const logger = createLogger('info', { write: (line: string) => output.push(line) });
  const marker = 'omit-this-value';
  logger.info({
    requestId: 'keep',
    password: marker,
    POSTGRES_PASSWORD: marker,
    db: { TEST_DATABASE_URL: marker },
    apiKey: marker,
    GITLAB_ACCESS_TOKEN: marker,
    GEMINI_API_KEY: marker,
    OPERATOR_TOKEN: marker,
    REVIEWER_TOKEN: marker,
    'x-goog-api-key': marker,
    modelOutput: marker,
    prompt: marker,
    gitlab: { GITLAB_WEBHOOK_SIGNING_TOKEN: marker, 'private-token': marker },
    'webhook-signature': marker,
    rawBody: marker,
    connection: { DATABASE_URL: marker },
    headers: { authorization: marker },
    body: { evidence: marker },
    query: marker,
    err: new Error(marker),
  });
  expect(output.join('')).toContain('keep');
  expect(output.join('')).not.toContain(marker);
});
