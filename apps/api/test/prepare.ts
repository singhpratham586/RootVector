import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { testDatabase } from './test-database';

async function prepare() {
  const url = testDatabase();
  const admin = new Client({
    connectionString: new URL('/postgres', url).href,
    connectionTimeoutMillis: 3000,
  });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT FROM pg_database WHERE datname=$1', [
      'rootvector_test',
    ]);
    if (!rowCount) await admin.query('CREATE DATABASE rootvector_test');
  } finally {
    await admin.end();
  }

  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url.href, NODE_ENV: 'test' },
    stdio: 'inherit',
  });
}

void prepare().catch(() => {
  console.error(
    'Test setup failed. Check local TEST_DATABASE_URL, database creation rights and migrations.',
  );
  process.exitCode = 1;
});
