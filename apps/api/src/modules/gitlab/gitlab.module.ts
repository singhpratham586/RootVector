import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { GitLabEventsController } from './gitlab-events.controller';
import { GitLabEventsService } from './gitlab-events.service';
import { GitLabRestController } from './gitlab-rest.controller';
import { GitLabBinding } from './gitlab.binding';
import { GitLabClient } from './gitlab.client';

@Module({
  imports: [DatabaseModule],
  controllers: [GitLabEventsController, GitLabRestController],
  providers: [GitLabBinding, GitLabClient, GitLabEventsService],
})
export class GitLabModule {}
