import { Injectable, NotFoundException } from '@nestjs/common';
import { type PageQuery, pageOf, windowFor } from '../../common/pagination';
import { DatabaseService } from '../../database/database.service';
import type { CreateProjectDto } from './projects.dto';

@Injectable()
export class ProjectsService {
  constructor(private readonly db: DatabaseService) {}

  create({ name, description }: CreateProjectDto) {
    return this.db.project.create({ data: { name: name.trim(), description } });
  }

  async list(query: PageQuery) {
    const [items, total] = await this.db.$transaction(
      [
        this.db.project.findMany({
          ...windowFor(query),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.project.count(),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return pageOf(query, items, total);
  }

  async get(id: string) {
    const project = await this.db.project.findUnique({ where: { id } });
    if (!project) {
      throw new NotFoundException({ code: 'PROJECT_NOT_FOUND', message: 'Project not found' });
    }
    return project;
  }
}
