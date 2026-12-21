import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { HealthController } from './health.controller';
import { RedisService } from './redis.service';

@Module({ imports: [DatabaseModule], controllers: [HealthController], providers: [RedisService] })
export class HealthModule {}
