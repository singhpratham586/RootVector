import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { CorrelationModule } from './modules/correlation/correlation.module';
import { EvidenceModule } from './modules/evidence/evidence.module';
import { GitLabModule } from './modules/gitlab/gitlab.module';
import { HealthModule } from './modules/health/health.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { InvestigationsModule } from './modules/investigations/investigations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { TelemetryModule } from './modules/telemetry/telemetry.module';

@Module({
  imports: [
    ConfigModule,
    TelemetryModule,
    CorrelationModule,
    HealthModule,
    ProjectsModule,
    IncidentsModule,
    InvestigationsModule,
    EvidenceModule,
    GitLabModule,
  ],
})
export class AppModule {}
