import {
  Injectable,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { type Job, Queue, Worker, createNodeRedisClient } from 'bullmq';
import { createClient } from 'redis';
import { z } from 'zod';
import { createLogger } from '../../common/logging';
import { AppConfig } from '../../config/environment';
import { DatabaseService } from '../../database/database.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import { CollectorService } from './collector.service';

type Task = { runId: string };
const name = 'correlation';
const attempts = 3;

@Injectable()
export class CorrelationWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private queue?: Queue<Task>;
  private worker?: Worker<Task>;
  private connection?: ReturnType<typeof createNodeRedisClient>;
  private timer?: NodeJS.Timeout;
  private publishing?: Promise<void>;
  private readonly logger;

  constructor(
    private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly collector: CollectorService,
    private readonly telemetry: TelemetryService,
  ) {
    this.logger = createLogger(
      config.values.NODE_ENV === 'test' ? 'silent' : config.values.LOG_LEVEL,
    );
  }

  onApplicationBootstrap() {
    const {
      CORRELATION_WORKER_ENABLED: enabled,
      REDIS_URL: url,
      NODE_ENV: env,
    } = this.config.values;
    if (!enabled) return;
    const connection = createNodeRedisClient(
      createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: 2000 } }),
    );
    this.connection = connection;
    // A blocking worker opened before the first successful connection can
    // wait indefinitely during shutdown if Redis has never been reachable.
    connection.on('error', () => this.logger.warn('Correlation Redis unavailable'));
    connection.once('ready', () => {
      if (this.connection === connection)
        this.start(connection, env === 'test' ? 'rootvector-test' : 'rootvector');
    });
  }

  private start(connection: ReturnType<typeof createNodeRedisClient>, prefix: string) {
    const options = { connection, prefix };
    this.queue = new Queue<Task>(name, { ...options, streams: { events: { maxLen: 1000 } } });
    this.queue.on('error', () => this.logger.warn('Correlation queue unavailable'));
    this.worker = new Worker<Task>(name, (job) => this.handle(job), { ...options, concurrency: 2 });
    this.worker.on('error', () => this.logger.warn('Correlation worker connection error'));

    const tick = () => {
      if (this.publishing) return;
      this.publishing = this.dispatch()
        .catch(() => {
          this.telemetry.dispatchFailed();
          this.logger.warn('Correlation dispatch delayed');
        })
        .finally(() => {
          this.publishing = undefined;
        });
    };
    this.timer = setInterval(tick, 1000);
    tick();
  }

  private async dispatch() {
    if (!this.queue || this.connection?.status !== 'ready') return;
    // Claim a bounded batch in one statement. A crash before queue.addBulk
    // or a lost Redis job makes the unfinished run eligible again in 30s.
    const batch = await this.db.$queryRaw<Task[]>`
      UPDATE "CorrelationRun" SET "nextDispatchAt" = now() + interval '30 seconds'
      WHERE id IN (
        SELECT id FROM "CorrelationRun"
        WHERE status = 'PENDING' AND "nextDispatchAt" <= now()
        ORDER BY "nextDispatchAt", id LIMIT 20 FOR UPDATE SKIP LOCKED
      ) RETURNING id AS "runId"`;
    if (batch.length === 0) return;
    await this.queue.addBulk(
      batch.map((data) => ({
        name: 'collect',
        data,
        opts: {
          jobId: data.runId,
          attempts,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: true,
          removeOnFail: true,
        },
      })),
    );
  }

  private async handle(job: Job<Task>) {
    const id = z.uuid().safeParse(job.data?.runId);
    if (!id.success || job.id !== id.data || job.name !== 'collect') return;
    const runId = id.data;
    const started = performance.now();
    try {
      const result = await this.collector.process(runId);
      if (result) {
        const durationMs = performance.now() - started;
        this.telemetry.run('completed', durationMs);
        this.logger.info(
          { ...result, runId, durationMs: Math.round(durationMs) },
          'Correlation completed',
        );
      }
    } catch {
      const attempt = job.attemptsMade + 1;
      if (attempt >= attempts) {
        // If PostgreSQL is down the failure record can fail too. Keep the
        // pending row recoverable and keep raw driver errors out of Redis.
        const failed = await this.collector.fail(runId).catch(() => undefined);
        if (failed) {
          this.telemetry.run('failed', performance.now() - started);
          this.logger.error({ ...failed, runId, attempt }, 'Correlation failed');
          throw new Error('Correlation failed');
        }
      }
      this.telemetry.run('retry', performance.now() - started);
      this.logger.warn({ runId, attempt }, 'Correlation attempt deferred');
      throw new Error('Correlation attempt deferred');
    }
  }

  async beforeApplicationShutdown() {
    clearInterval(this.timer);
    const connection = this.connection;
    this.connection = undefined;
    const offline = connection?.status !== 'ready';
    if (offline) connection?.disconnect();
    await this.publishing;
    await this.worker?.close(offline);
    await this.queue?.close();
    if (!offline) connection?.disconnect();
  }
}
