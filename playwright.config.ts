import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { testDatabase } from './apps/api/test/test-database';
const database = testDatabase();
const redis = new URL(process.env.REDIS_URL!);
if (!['127.0.0.1', 'localhost'].includes(redis.hostname)) throw Error('Requires local Redis');
redis.pathname = '/15';
const baseURL = 'http://127.0.0.1:23917';
process.env.TEST_BASE = baseURL;
process.env.TEST_OPERATOR ??= randomUUID();
process.env.TEST_REVIEWER ??= randomUUID();
export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 100000,
  expect: { timeout: 10000 },
  use: {
    baseURL,
    channel: process.env.BROWSER_CHANNEL || undefined,
    viewport: { width: 1366, height: 880 },
  },
  webServer: {
    command: 'node apps/api/dist/main.js',
    url: baseURL + '/api/v1/health/ready',
    timeout: 60000,
    env: {
      NODE_ENV: 'production',
      PORT: '23917',
      BIND_HOST: '127.0.0.1',
      CORS_ORIGIN: baseURL,
      LOG_LEVEL: 'silent',
      DATABASE_URL: database.href,
      OPERATOR_TOKEN: process.env.TEST_OPERATOR,
      REVIEWER_TOKEN: process.env.TEST_REVIEWER,
      REDIS_URL: redis.href,
      GEMINI_ENABLED: 'false',
      GEMINI_API_KEY: '',
      GITLAB_ACCESS_TOKEN: '',
      GITLAB_WEBHOOK_SIGNING_TOKEN: '',
      GITLAB_PROJECT_ID: '',
      GITLAB_LOCAL_PROJECT_ID: '',
      CORRELATION_WORKER_ENABLED: 'true',
    },
  },
});
