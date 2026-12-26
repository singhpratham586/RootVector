import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { StreamController } from './modules/stream/stream.controller';
import { ConfigModule } from './config/config.module';
import { CorrelationModule } from './modules/correlation/correlation.module';
import { EvidenceModule } from './modules/evidence/evidence.module';
import { GitLabModule } from './modules/gitlab/gitlab.module';
import { HealthModule } from './modules/health/health.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { InvestigationsModule } from './modules/investigations/investigations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { RecommendationsModule } from './modules/recommendations/recommendations.module';
import { SessionController } from './modules/access/session.controller';
import { TelemetryModule } from './modules/telemetry/telemetry.module';

@Module({
  controllers: [SessionController, StreamController],
  imports: [
    DatabaseModule,
    ConfigModule,
    TelemetryModule,
    CorrelationModule,
    HealthModule,
    ProjectsModule,
    RecommendationsModule,
    IncidentsModule,
    InvestigationsModule,
    EvidenceModule,
    GitLabModule,
  ],
})
export class AppModule {}
