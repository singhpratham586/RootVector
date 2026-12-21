import { loadEnv } from '../src/config/load-env';

export function testDatabase() {
  loadEnv();
  const value = process.env.TEST_DATABASE_URL;
  if (!value || process.env.NODE_ENV === 'production') {
    throw new Error('Set TEST_DATABASE_URL for local integration tests');
  }
  const url = new URL(value);
  if (
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/rootvector_test' ||
    url.search ||
    url.hash ||
    (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === url.pathname)
  ) {
    throw new Error(
      'Tests require a separate loopback database named rootvector_test without URL options',
    );
  }
  return url;
}
