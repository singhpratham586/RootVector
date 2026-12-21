import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

export function databaseOptions(connectionString: string) {
  return {
    adapter: new PrismaPg({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 2000,
      idleTimeoutMillis: 30000,
      statement_timeout: 5000,
      query_timeout: 6000,
    }),
  };
}

export function createClient(url: string) {
  return new PrismaClient(databaseOptions(url));
}
