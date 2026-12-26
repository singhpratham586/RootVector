import { defineConfig } from '@playwright/test';
export default defineConfig({
  globalSetup: './tests/start-server.ts',
  testDir: './tests',
  workers: 1,
  timeout: 100000,
  expect: { timeout: 10000 },
  use: {
    baseURL: 'http://127.0.0.1:23917',
    channel: process.env.BROWSER_CHANNEL || undefined,
    viewport: { width: 1366, height: 880 },
  },
});
