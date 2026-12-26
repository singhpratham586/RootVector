import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';
import { MeterProvider } from '@opentelemetry/sdk-metrics';

const methods = new Set(['GET', 'POST', 'PATCH', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
const duration = {
  unit: 's',
  advice: { explicitBucketBoundaries: [0.005, 0.025, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30] },
};

@Injectable()
export class TelemetryService implements OnApplicationShutdown {
  // Scrape through Nest. Each application owns its instruments and opens no extra port.
  readonly exporter = new PrometheusExporter({
    preventServerStart: true,
    withoutTargetInfo: true,
    withoutScopeInfo: true,
  });
  private readonly provider = new MeterProvider({ readers: [this.exporter] });
  private readonly meter = this.provider.getMeter('rootvector');
  private readonly requests = this.meter.createCounter('rootvector_http_requests', {
    description: 'HTTP requests by method and response class, including aborted requests.',
  });
  private readonly latency = this.meter.createHistogram(
    'rootvector_http_request_duration_seconds',
    { ...duration, description: 'Elapsed time from request entry to connection close.' },
  );
  private readonly events = this.meter.createCounter('rootvector_correlation_events', {
    description: 'Lifecycle events for correlation runs. A run may emit multiple events.',
  });
  private readonly attempts = this.meter.createHistogram(
    'rootvector_correlation_attempt_duration_seconds',
    { ...duration, description: 'Elapsed time per correlation worker attempt.' },
  );
  private readonly failures = this.meter.createCounter('rootvector_dispatch_failures', {
    description: 'Failures while dispatching pending correlation work.',
  });

  http(method: string, status: number, durationMs: number) {
    const labels = {
      method: methods.has(method) ? method : 'OTHER',
      status_class: status >= 100 && status < 600 ? Math.floor(status / 100) + 'xx' : 'unknown',
    };
    this.requests.add(1, labels);
    this.latency.record(durationMs / 1000, labels);
  }

  run(outcome: 'requested' | 'completed' | 'failed' | 'retry', durationMs?: number) {
    this.events.add(1, { outcome });
    if (durationMs !== undefined) this.attempts.record(durationMs / 1000, { outcome });
  }

  dispatchFailed() {
    this.failures.add(1);
  }

  onApplicationShutdown() {
    return this.provider.shutdown();
  }
}
