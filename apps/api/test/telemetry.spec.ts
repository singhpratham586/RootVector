import { Test } from '@nestjs/testing';
import request from 'supertest';
import { TelemetryModule } from '../src/modules/telemetry/telemetry.module';
import { TelemetryService } from '../src/modules/telemetry/telemetry.service';

it('exports cumulative HTTP and worker metrics with bounded labels in seconds', async () => {
  const moduleRef = await Test.createTestingModule({ imports: [TelemetryModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api/v1');
  await app.init();
  try {
    const metrics = app.get(TelemetryService);
    metrics.http('GET', 200, 125);
    metrics.http('GET', 202, 375);
    metrics.http('private-value', 0, 0);
    metrics.run('requested');
    metrics.run('retry', 200);
    metrics.run('completed', 250);
    metrics.dispatchFailed();
    const { text } = await request(app.getHttpServer())
      .get('/api/v1/metrics')
      .expect('Content-Type', /text\/plain/)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(text).toContain('rootvector_http_requests_total{method="GET",status_class="2xx"} 2');
    expect(text).toContain(
      'rootvector_http_request_duration_seconds_sum{method="GET",status_class="2xx"} 0.5',
    );
    expect(text).toContain('method="OTHER"');
    expect(text).not.toContain('private-value');
    expect(text).toContain('rootvector_correlation_events_total{outcome="requested"} 1');
    expect(text).toContain(
      'rootvector_correlation_attempt_duration_seconds_sum{outcome="completed"} 0.25',
    );
    expect(text).toContain('rootvector_dispatch_failures_total 1');
  } finally {
    await app.close();
  }
});
