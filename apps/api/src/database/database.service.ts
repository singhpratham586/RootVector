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
    // Verify that the incident table is readable, including on an empty database.
    await this.incident.findFirst({ select: { id: true } });
  }

  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
