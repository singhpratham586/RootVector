# Simulate an incident and inspect the worker's evidence

RootVector ships one NestJS application. Its HTTP routes, dispatcher and BullMQ worker run in the same process. An API request can return once PostgreSQL commits the work. A report appears after the worker completes.

## Try a pool timeout in PowerShell

Follow the [local setup](../../README.md#start-locally). For an existing host installation, run `pnpm install --frozen-lockfile`, `pnpm db:generate` and `pnpm db:migrate` with local PostgreSQL and Redis available. Start `pnpm dev` and use a second terminal for the exercise. The default `CORRELATION_WORKER_ENABLED=true` runs the worker. No GitLab account or credentials are needed.

```powershell
$api = 'http://127.0.0.1:3000/api/v1'
Invoke-RestMethod "$api/health/ready" | Format-List
$project = Invoke-RestMethod "$api/projects" -Method Post -ContentType 'application/json' -Body '{"name":"Orders lab"}'
$receipt = Invoke-RestMethod "$api/projects/$($project.id)/simulations" -Method Post -ContentType 'application/json' -Body '{"scenario":"POOL_EXHAUSTION"}'
$incident = "$api/incidents/$($receipt.incidentId)"
$runUrl = "$incident/correlations/$($receipt.runId)"
for ($i = 0; $i -lt 30; $i++) {
  $run = Invoke-RestMethod $runUrl
  if ($run.status -ne 'PENDING') { break }
  Start-Sleep -Seconds 1
}
$run | Format-List id, status, correlationId
$run.report.matches | Format-List rule, reason, evidenceIds
(Invoke-RestMethod "$incident/evidence").items | Format-Table id, type, title, observedAt
(Invoke-RestMethod "$incident/audit").items | Format-Table action, actorType
(Invoke-RestMethod "$api/metrics") -split "`n" | Select-String '^rootvector_correlation_events_total'
```

Find the two IDs cited by each rule in the evidence list. Both pool matches use the same utilization sample. The [worked example](../research/day-03-correlation.md) explains why a reviewer should also check request volume and query duration.

| Simulation              | Expected rule matches                  |
| ----------------------- | -------------------------------------- |
| `POOL_EXHAUSTION`       | `POOL_SIZE_REDUCED` and `POOL_TIMEOUT` |
| `DEPLOYMENT_REGRESSION` | `DEPLOYMENT_5XX`                       |
| `CI_FAILURE`            | `PIPELINE_JOB_FAILURE`                 |

Each simulation creates a fresh, labeled incident and a short synthetic timeline in the selected project. The route returns 403 in production. It never changes a real service, deploys code or imports GitLab deliveries.

## Correlate an existing incident

Use the incident UUID in `POST /api/v1/incidents/{id}/correlations`. No body is required. A 202 response includes `incidentId` and `runId`. Concurrent requests for the same incident reuse its pending run. Poll `GET /api/v1/incidents/{id}/correlations/{runId}` or page through `GET /api/v1/incidents/{id}/correlations`. A new request after completion or failure creates a separate run.

- The [collector](../../apps/api/src/modules/correlation/collector.service.ts) reads the incident's evidence within 15 minutes on either side of detection. If the incident belongs to the [currently linked GitLab project](gitlab-integration.md), the worker also imports up to the newest 50 failed pipeline and job deliveries in that window. It uses local receipt time because a signed delivery can arrive late.
- Each imported row has a `gitLabEventId` and an audit entry. User-supplied labels such as `source=gitlab` cannot set this foreign key. A subsequent run reuses existing imports. Old imports remain visible in evidence after a binding change, but the collector excludes imports outside the active binding.
- The report lists up to the newest 200 eligible evidence IDs, a count of newly collected records, and rule matches with reasons. `truncated=true` flags an exceeded limit. Repeating a run examines the latest window again. It does not page through older excluded records.
- Empty matches are valid. Out-of-window evidence, missing metadata and delayed events can leave a rule silent. Reports preserve earlier results. Only a person changes the incident status.

## Why the queue survives interrupted publication

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant P as PostgreSQL
    participant D as Dispatcher
    participant R as Redis
    participant W as BullMQ worker
    C->>A: Request correlation
    A->>P: Save pending run and audit entry together
    A-->>C: Run ID
    D->>P: Claim due rows for 30 seconds
    D->>R: Publish one job per run ID
    R->>W: Deliver job
    W->>P: Lock pending run and collect scoped evidence
    W->>P: Commit report, evidence and audit together
    W-->>R: Acknowledge job
    C->>A: Read saved report
```

The pending run is a transactional outbox. Every second the [dispatcher](../../apps/api/src/modules/correlation/correlation.worker.ts) claims up to 20 due rows with `FOR UPDATE SKIP LOCKED`. Another dispatcher skips those locks. If a process stops between claiming and publishing, an unfinished row becomes eligible again after 30 seconds. Only the run ID goes into the job's application payload.

BullMQ uses the run ID as a [custom job ID](https://docs.bullmq.io/guide/jobs/job-ids). Two jobs can run concurrently. Each delivery can make three processor attempts with [exponential backoff](https://docs.bullmq.io/guide/retrying-failing-jobs) starting at one second. The database lock and the unique incident and delivery pair protect against redelivery after a commit. Completed and failed jobs leave the queue, while PostgreSQL retains the outcome and audit trail. This provides idempotent effects under repeated delivery.

After the last processor error, a failed run and audit entry are saved together. If PostgreSQL itself is unavailable the row can stay pending until a later dispatch. Three attempts is a limit per queued job. An interruption can result in a new job for the same run.

## Observe and troubleshoot

- A persistent `PENDING` status can mean Redis is unavailable, the worker is paused or the dispatcher is waiting for its claim to expire. Check `CORRELATION_WORKER_ENABLED`, readiness, logs and the run's correlation ID. Re-enable the worker and restart the API to drain pending work.
- For `FAILED`, check the audit trail and worker logs. Resolve the underlying problem and request a fresh run. Driver errors and evidence content stay out of the queue error message.
- `GET /api/v1/metrics` exposes [OpenTelemetry metrics in Prometheus format](https://opentelemetry.io/docs/languages/js/exporters/). Check `rootvector_http_requests_total`, `rootvector_http_request_duration_seconds`, `rootvector_correlation_events_total`, `rootvector_correlation_attempt_duration_seconds` and `rootvector_dispatch_failures_total`. Series appear after their first observation and reset on restart. Counts track process activity. Use PostgreSQL for historical outcomes. Readiness checks the database and Redis connectivity. It cannot prove that jobs are progressing.
- Compose uses Redis append-only persistence and [noeviction](https://docs.bullmq.io/guide/going-to-production). Use a dedicated Redis instance per environment. Integration tests require a standalone loopback Redis with logical database 15 available. BullMQ's [node-redis adapter](https://docs.bullmq.io/guide/connections) uses the existing Redis client library.
