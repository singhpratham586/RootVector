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
    connection: { DATABASE_URL: marker },
    headers: { authorization: marker },
    body: { evidence: marker },
    query: marker,
    err: new Error(marker),
  });
  expect(output.join('')).toContain('keep');
  expect(output.join('')).not.toContain(marker);
});
