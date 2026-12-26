import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { CollectorService } from './collector.service';
import { CorrelationController } from './correlation.controller';
import { CorrelationService } from './correlation.service';
import { CorrelationWorker } from './correlation.worker';

@Module({
  imports: [DatabaseModule],
  controllers: [CorrelationController],
  providers: [CorrelationService, CollectorService, CorrelationWorker],
})
export class CorrelationModule {}
