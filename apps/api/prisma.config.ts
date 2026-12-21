import { defineConfig } from 'prisma/config';
import { loadEnv } from './src/config/load-env';

loadEnv();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  // Client generation during an image build needs no database credentials.
  datasource: { url: process.env.DATABASE_URL },
});
