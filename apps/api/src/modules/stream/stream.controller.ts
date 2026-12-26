import { Controller, Param, ParseUUIDPipe, Sse } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { distinctUntilChanged, exhaustMap, map, merge, timer } from 'rxjs';
import { DatabaseService } from '../../database/database.service';
import { requireIncident } from '../incidents/require-incident';

@Controller('incidents')
@ApiTags('Incidents')
export class StreamController {
  constructor(private readonly db: DatabaseService) {}
  @Sse(':id/stream')
  @ApiBearerAuth()
  @ApiProduces('text/event-stream')
  @ApiOperation({ summary: 'Receive an initial audit revision and subsequent changes' })
  async stream(@Param('id', ParseUUIDPipe) id: string) {
    await requireIncident(this.db, id);
    // Each visible mutation appends an audit row in the same transaction.
    // Counting rows also catches transactions that commit out of timestamp order.
    const changes = timer(0, 3000).pipe(
      exhaustMap(() => this.db.auditLog.count({ where: { incidentId: id } })),
      distinctUntilChanged(),
      map((revision) => ({ type: 'snapshot', data: { revision } })),
    );
    return merge(changes, timer(20000, 20000).pipe(map(() => ({ type: 'heartbeat', data: {} }))));
  }
}
