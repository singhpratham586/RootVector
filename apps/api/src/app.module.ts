import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { EvidenceModule } from './modules/evidence/evidence.module';
import { GitLabModule } from './modules/gitlab/gitlab.module';
import { HealthModule } from './modules/health/health.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { ProjectsModule } from './modules/projects/projects.module';

@Module({
  imports: [
    ConfigModule,
    HealthModule,
    ProjectsModule,
    IncidentsModule,
    EvidenceModule,
    GitLabModule,
  ],
})
export class AppModule {}
