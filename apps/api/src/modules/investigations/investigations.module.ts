import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { InvestigationsController } from './investigations.controller';
import { InvestigationsService } from './investigations.service';
import { InvestigationProvider } from './provider';

@Module({
  imports: [DatabaseModule],
  controllers: [InvestigationsController],
  providers: [InvestigationsService, InvestigationProvider],
})
export class InvestigationsModule {}
