import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { AppConfig } from '../config/environment';
import { PrismaClient } from '../generated/prisma/client';
import { databaseOptions } from './client';

@Injectable()
export class DatabaseService extends PrismaClient implements OnApplicationShutdown {
  constructor(config: AppConfig) {
    super(databaseOptions(config.values.DATABASE_URL));
  }

  async ping() {
    // Check each migration even on an empty database. Readiness stays local.
    await Promise.all([
      this.incident.findFirst({ select: { id: true } }),
      this.gitLabEvent.findFirst({ select: { id: true } }),
      this.correlationRun.findFirst({ select: { id: true } }),
      this.investigation.findFirst({ select: { id: true } }),
      this.recommendation.findFirst({ select: { id: true } }),
    ]);
  }

  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
