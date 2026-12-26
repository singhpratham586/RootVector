import type { FullConfig } from '@playwright/test';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { testDatabase } from '../apps/api/test/test-database';

// Own the Node child directly. On Windows, killing a shell wrapper can leave its API running.
export default async function start(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const database = testDatabase();
  const redis = new URL(process.env.REDIS_URL!);
  if (!['127.0.0.1', 'localhost'].includes(redis.hostname) || redis.search || redis.hash)
    throw Error('Requires local Redis without URL options');
  redis.pathname = '/15';
  const url = baseURL + '/api/v1/health/ready';
  if (await fetch(url).catch(() => null)) throw Error('Test server port is already in use');
  process.env.TEST_BASE = baseURL;
  process.env.TEST_OPERATOR = randomUUID();
  process.env.TEST_REVIEWER = randomUUID();
  const server = spawn(process.execPath, ['apps/api/dist/main.js'], {
    windowsHide: true,
    stdio: 'inherit',
    env: {
      ...process.env,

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
  });
  const close = () => {
    server.kill();
  };
  try {
    for (let i = 0; i < 120; i++) {
      if (server.exitCode !== null) throw Error('Test API exited before it was ready');
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => null);
      if (response?.ok) return close;
      await sleep(500);
    }
    throw Error('Test API did not become ready');
  } catch (error) {
    close();
    throw error;
  }
}
