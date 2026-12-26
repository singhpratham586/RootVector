# RootVector

**Evidence-backed incident investigation for modern software delivery.**

RootVector connects deployments, pipeline failures and service signals in an incident timeline. Inspect the evidence behind a hypothesis, find gaps and record a human decision.

[**Open the live demo**](https://rootvector-pqge.onrender.com) · [Dashboard guide](docs/daily-progress/day-06.md) · [Evaluation results](docs/research/day-05-evaluation.md) · [Release verification](docs/daily-progress/day-07.md) · [Deployment](docs/architecture/deployment.md)

Choose **Checkout errors after a release**, select the release marker and follow citations E2 and E4 to the error spike. The public examples use synthetic data and hand-written hypotheses. Private workspaces require separate operator and reviewer credentials. The free host can take a minute to wake up. The demo database is scheduled to expire on 25 January 2027.

## Why keep a separate incident history?

A spike in checkout timeouts might follow a deployment, a configuration change or an upstream outage. Observations often live in separate consoles and chat threads. A timeline needs to distinguish the moment a metric changed from the moment someone attached it to the investigation.

RootVector stores incident evidence, audit entries and GitLab deliveries separately. A failed pipeline is a useful clue. By itself it cannot establish that customers saw an outage. A person decides which observations belong in an incident and moves it through review. Five deterministic rules flag related observations and cite the evidence for each match. An optional Gemini request can propose explanations. RootVector checks the citations and calculates an evidence score for each explanation.

## What works

- Create projects and incidents. Browse, filter and sort incidents with bounded pagination.
- Attach evidence with an observation time and optional metadata. Read an incident's audit history.
- Enforce five status transitions and record successful writes atomically. Concurrent decisions use conditional database writes.
- Check the process and dependencies independently. Trace requests with structured logs and request IDs.
- Explore an OpenAPI contract, load simulated incidents and run tests against a separate database.
- Read one linked GitLab project's details, pipelines and jobs on demand.
- Verify signed pipeline and job webhooks. Store one observation per delivery ID and browse its history separately from incidents.
- Simulate a deployment regression, database pool exhaustion or CI failure without affecting a live service.
- Run evidence collection through BullMQ. Review rule matches, run history and OpenTelemetry metrics in Prometheus format.
- Preview a bounded set of observations without contacting a model. Request an investigation explicitly and inspect the saved hypotheses, citations and missing evidence.
- Propose an evidence-backed recommendation, require a separate reviewer and audit one final decision.

```mermaid
flowchart LR
    Client[Vue workspace or API client] -->|HTTP and SSE| API
    subgraph API[NestJS process]
        HTTP[Logging and validation] --> Projects
        HTTP --> Incidents
        HTTP --> Evidence
        HTTP --> Health
        HTTP --> Integration[GitLab integration]
        HTTP --> Runs[Simulation and correlation requests]
        HTTP --> Investigations
        Investigations --> DB
        Runs --> DB
        Dispatcher -->|Claim pending runs| DB
        Worker[BullMQ worker] -->|Read evidence and save reports| DB
        Integration --> DB
        Projects --> DB[Prisma and pg]
        Incidents --> DB
        Evidence --> DB
        Health --> DB
    end
    DB --> PG[(PostgreSQL)]
    Health -->|PING| Redis[(Redis)]
    Dispatcher -->|Publish run IDs| Redis
    Redis -->|Deliver jobs| Worker
    Integration -->|Read via REST| Remote[GitLab]
    Remote -->|Signed webhooks| API
    Investigations -->|Opt-in structured observations| Gemini
```

The pnpm workspace contains a Vue 3 and Tailwind dashboard and a strict TypeScript backend. It uses Node.js 26 LTS, NestJS 12, Prisma 7, PostgreSQL 18, Redis 8, Zod, Pino and Swagger. Docker Compose manages the local stack. Jest and Supertest cover behavior, with ESLint and Prettier for code checks. See the [version research](docs/research/day-01-backend-foundations.md).

A **Project** owns **Incidents** and **GitLabEvent** rows. Each incident owns **Evidence**, **AuditLog** and **CorrelationRun** records. Each completed correlation report can have one **Investigation**. UUID keys, restricted foreign keys and timezone-aware timestamps preserve those links. The [database guide](docs/architecture/database-design.md) explains the indexes, constraints and future entities.

## Start locally

The built API serves the dashboard at [localhost:3000](http://localhost:3000). For frontend development run `pnpm dev:web` alongside `pnpm dev`. Open [localhost:5173](http://localhost:5173). Set `API_ORIGIN` if your API is on a different port.

Use Docker Desktop with Linux containers on Windows, or Docker Engine with the Compose plugin on Linux. Run from the repository root. Host development and tests also require Node 26 and pnpm 11.25.0. The tested Node patch is 26.15.1.

```powershell
git clone https://github.com/singhpratham586/RootVector.git
Set-Location RootVector
Copy-Item .env.example .env
```

On Linux use `cd RootVector` and `cp .env.example .env` after cloning. Preserve any existing local environment file. Choose one private URL-safe password consisting of letters and digits and replace every `replace_with_local_value` in your local copy. The published ports must be free.

### Option A · Host API with databases in Docker

```powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
docker compose up -d --wait postgres redis
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm dev
```

The seed is optional. It creates three simulated projects, ten incidents and related evidence and audit entries using stable IDs. Repeating it preserves existing rows. `pnpm dev` compiles and starts the server. Restart it after changes. Use Ctrl+C to stop the API and `docker compose stop` to stop the containers.

### Option B · Run all three services in Docker

Stop any host API using the same port first.

```powershell
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
docker compose logs --tail 50 api
```

After the database services are healthy, the API container applies pending migrations and starts as the unprivileged Node user. Seed explicitly with `docker compose exec api pnpm db:seed` if desired. Stop with `docker compose stop`. The named volumes persist. The full container startup still needs verification on an accessible Docker engine. See [Day 1 results](docs/daily-progress/day-01.md).

### Environment

| Setting                                           | Local behavior                                                                                                                                 |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                        | Use `development`. The seed CLI rejects production and unknown modes.                                                                          |
| `OPERATOR_TOKEN` and `REVIEWER_TOKEN`             | Two independent secrets, mandatory in production and for human reviews. See [access setup](docs/architecture/review.md).                       |
| `PORT`                                            | Defaults in the example to 3000. Compose maps this host port to 3000 in the API container.                                                     |
| `POSTGRES_PASSWORD`                               | Local database initialization secret. Match it in both URLs. Editing it later does not rotate an existing volume's credentials.                |
| `DATABASE_URL`                                    | Local PostgreSQL URL targeting `rootvector` on 127.0.0.1 port 5432.                                                                            |
| `TEST_DATABASE_URL`                               | Separate loopback database `rootvector_test`, without URL options. Required only for integration tests.                                        |
| `REDIS_URL`                                       | Local Redis URL on 127.0.0.1 port 6379.                                                                                                        |
| `CORRELATION_WORKER_ENABLED`                      | Defaults to `true`. Set to `false` to pause local dispatch and processing. Pending requests remain in PostgreSQL.                              |
| `LOG_LEVEL`                                       | Pino threshold, typically `info`. Use `debug` for local diagnostics.                                                                           |
| `CORS_ORIGIN`                                     | One exact HTTP or HTTPS browser origin, without a trailing slash.                                                                              |
| `BIND_HOST`                                       | Host default is 127.0.0.1. Leave it unset. Compose listens on all interfaces **inside** the API container and publishes only on host loopback. |
| `GITLAB_BASE_URL`                                 | Trusted HTTPS origin, default `https://gitlab.com`.                                                                                            |
| `GITLAB_LOCAL_PROJECT_ID` and `GITLAB_PROJECT_ID` | Pair an existing RootVector UUID with a numeric GitLab project ID. Leave both blank to disable the integration.                                |
| `GITLAB_ACCESS_TOKEN`                             | Optional for REST. Use a project token with `read_api` for private reads.                                                                      |
| `GITLAB_WEBHOOK_SIGNING_TOKEN`                    | Optional GitLab signing token. The receiver stays disabled without it.                                                                         |
| `GEMINI_ENABLED`                                  | Defaults to `false`. Local previews and the test suite need no key.                                                                            |
| `GEMINI_MODEL`                                    | Defaults to `gemini-3.1-flash-lite`. A server operator can select `gemini-3.5-flash-lite`.                                                     |
| `GEMINI_API_KEY`                                  | Set only in a private environment. Required when Gemini is enabled.                                                                            |

A container's localhost refers to itself. The containerized API uses the private Compose network and service names `postgres` and `redis`. A host process reaches the same services through the published loopback ports. No external account or API token is required.

If another project already occupies 5432 or 6379, leave it running. Set `POSTGRES_HOST_PORT=15432` and `REDIS_HOST_PORT=16379` in your local `.env` if those ports are free. Match the PostgreSQL port in both `DATABASE_URL` and `TEST_DATABASE_URL`, and the Redis port in `REDIS_URL`. The container ports stay at 5432 and 6379. Verify the mappings with `docker compose port postgres 5432` and `docker compose port redis 6379`.

## Use the API

Open [Swagger UI](http://127.0.0.1:3000/docs) or [OpenAPI JSON](http://127.0.0.1:3000/docs-json). The following routes are relative to `http://127.0.0.1:3000/api/v1`.

| Method and path                                                | Behavior                                                                                                   |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /health/live`                                             | Process response                                                                                           |
| `GET /health/ready`                                            | Check the incident, event, correlation and investigation tables and ping Redis. Returns 503 if unavailable |
| `POST /projects`                                               | Create a project                                                                                           |
| `GET /projects`                                                | Page through projects                                                                                      |
| `GET /projects/:id`                                            | Retrieve a project                                                                                         |
| `POST /incidents`                                              | Create a manual incident in DETECTED and record its audit event                                            |
| `GET /incidents`                                               | Filter by `projectId`, `severity`, `status`. Use `sort=asc` or `sort=desc` for detection time              |
| `GET /incidents/:id`                                           | Retrieve the current incident                                                                              |
| `PATCH /incidents/:id/status`                                  | Request a permitted transition                                                                             |
| `POST /incidents/:id/evidence`                                 | Append an observation and record its audit event                                                           |
| `GET /incidents/:id/evidence`                                  | Read evidence, newest observation first                                                                    |
| `GET /incidents/:id/audit`                                     | Read audit history, oldest first                                                                           |
| `GET /projects/:id/gitlab/project`                             | Read the linked GitLab project                                                                             |
| `GET /projects/:id/gitlab/pipelines`                           | List pipelines, optionally filtered by `status`                                                            |
| `GET /projects/:id/gitlab/pipelines/:pipelineId/jobs`          | List jobs for a pipeline, optionally filtered by `status`                                                  |
| `POST /webhooks/gitlab`                                        | Verify a signed delivery and acknowledge new or duplicate events                                           |
| `GET /projects/:id/gitlab/events`                              | List stored events newest receipt first, optionally filtered by `kind=PIPELINE` or `kind=JOB`              |
| `POST /projects/:id/simulations`                               | Create a labeled simulated incident and request correlation in one transaction                             |
| `POST /incidents/:id/correlations`                             | Request collection and correlation. Returns 202 with the new or pending run ID                             |
| `GET /incidents/:id/correlations`                              | List correlation runs, newest first                                                                        |
| `GET /incidents/:id/correlations/:runId`                       | Inspect status and evidence matches                                                                        |
| `GET /incidents/:id/correlations/:runId/investigation-preview` | Preview the selected evidence without calling Gemini                                                       |
| `POST /incidents/:id/investigations`                           | Request or reuse an investigation for a completed `correlationRunId`                                       |
| `GET /incidents/:id/investigations`                            | List saved investigation summaries                                                                         |
| `GET /incidents/:id/investigations/:investigationId`           | Inspect inputs, hypotheses, scores, gaps or failure code                                                   |
| `GET /metrics`                                                 | Scrape this process's HTTP and worker metrics in Prometheus text format                                    |

Review endpoints include `GET /session`, `GET` and `POST /incidents/:id/recommendations` and `POST /recommendations/:id/review`. See [roles and request bodies](docs/architecture/review.md).

Local lists return `{items, page, limit, total}`. The two live GitLab lists omit `total` because upstream counts can be unavailable. Defaults are `page=1` and `limit=20`, with a maximum of 100 items per page. Detection order defaults to descending. The UUID breaks timestamp ties. Timestamps sent by clients require a UTC offset or Z.

The [GitLab setup guide](docs/architecture/gitlab-integration.md) walks through a public project without credentials. GitLab read routes use the local project UUID for `:id`. Live GitLab IDs are numbers. Stored pipeline and job IDs are returned as decimal strings to preserve PostgreSQL bigint values. A REST read does not populate event history.

The [simulation guide](docs/architecture/correlation.md) takes you from a PowerShell request to a completed report. The worker runs inside the API process. Manual incidents use an explicit correlation request so that incoming webhooks alone never declare an outage. A report is a snapshot. Request another run when evidence arrives late.

The [investigation guide](docs/architecture/investigations.md) continues from that report. An eligible investigation sends up to 12 structured observations and verified rule pairs to Gemini only after local opt-in and an explicit POST. External requests can consume quota. A replay returns the saved outcome, including any failure. Check the response's `status` field.

```mermaid
stateDiagram-v2
    [*] --> DETECTED
    DETECTED --> INVESTIGATING
    INVESTIGATING --> AWAITING_REVIEW
    AWAITING_REVIEW --> INVESTIGATING
    AWAITING_REVIEW --> RESOLVED
    RESOLVED --> CLOSED
```

Only the five arrows between named states are valid updates. Review may request further investigation. Resolution records `resolvedAt`, closure preserves it and CLOSED is terminal. Skipping a state, repeating it or losing a competing write returns 409. Refresh the incident before deciding what to do next.

### Try a manual incident in PowerShell

```powershell
$api = 'http://127.0.0.1:3000/api/v1'
Invoke-RestMethod "$api/health/ready"
$project = Invoke-RestMethod "$api/projects" -Method Post -ContentType 'application/json' -Body '{"name":"Checkout"}'
$report = @{projectId=$project.id; title='Pool exhausted'; severity='SEV2'} | ConvertTo-Json
$incident = Invoke-RestMethod "$api/incidents" -Method Post -ContentType 'application/json' -Body $report
$url = "$api/incidents/$($incident.id)"
Invoke-RestMethod "$url/status" -Method Patch -ContentType 'application/json' -Body '{"status":"INVESTIGATING"}'
$sample = '{"type":"LOG","source":"checkout","title":"Pool wait","content":"Simulated wait exceeded 2 seconds"}'
Invoke-RestMethod "$url/evidence" -Method Post -ContentType 'application/json' -Body $sample
(Invoke-RestMethod "$url/audit").items
```

On Linux, query with curl or use Swagger to run the same writes.

```sh
curl -fsS http://127.0.0.1:3000/api/v1/health/ready
curl -fsS -H 'Content-Type: application/json' -d '{"name":"Checkout"}' http://127.0.0.1:3000/api/v1/projects
curl -fsS 'http://127.0.0.1:3000/api/v1/incidents?severity=SEV2&sort=desc&limit=5'
```

Expect 201 for creation and 200 for reads and updates. A malformed UUID or invalid DTO gives 400, a missing record gives 404. Errors contain `statusCode`, `code`, `message`, `requestId` and `timestamp`. Use the response's `x-request-id` to find the log. A UUID in `x-correlation-id` groups related attempts.

### Try the synthetic investigation check

Run `pnpm check:investigation` to preview the pool exhaustion example in memory without a model request. See the [provider check](docs/architecture/investigations.md#2-check-the-provider-using-only-synthetic-data) for an optional one-request test using a private key.

## Verify changes

After installing dependencies, generating the client and starting the two database containers, run these commands from the root.

```powershell
pnpm db:validate
pnpm db:status
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:integration
pnpm build
docker compose config --quiet
```

Integration setup checks the test URL, creates `rootvector_test` if absent and applies migrations there. The local role needs database creation rights on first use. Tests retain their records and never truncate a database. Worker tests require a local standalone Redis instance. They write BullMQ keys under the `rootvector-test` prefix in logical database 15. Use a dedicated local development server. Tests never flush Redis. Jest uses Node's experimental VM modules for Nest's ESM packages. See [CONTRIBUTING](CONTRIBUTING.md) for the change workflow.

## Security and limits

- **Access control.** Development defaults to trusted loopback without credentials. Use production mode and two separate role credentials on any shared host. There is no tenant isolation. See the [review guide](docs/architecture/review.md).
- Never include secrets in evidence or metadata. The API stores these fields as submitted. Logs omit request payloads, authorization and query data. Audit actor classification is chosen by the server. USER with a null ID represents an anonymous local action.
- There are no delete routes. Foreign keys protect parent history. A privileged SQL user can still edit records. Audit history has no tamper-proof storage guarantee.
- Pagination uses offsets. A changing dataset can shift entries between requests. A very large dataset may need cursor pagination.
- Model output is advisory. The model receives no execution tools, credentials or approval capabilities. Only selected structured facts leave the application. Use a dedicated private project for provider tests. See [decision 004](docs/decisions/004-zero-ai-execution-authority.md).

## Milestones

| Day | Scope                                                                      | State                                                                     |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Backend architecture, infrastructure configuration and incident management | Implemented locally, [verification limits](docs/daily-progress/day-01.md) |
| 2   | GitLab REST, authenticated webhooks, event ingestion and idempotency       | Implemented locally, [verification limits](docs/daily-progress/day-02.md) |
| 3   | Simulation, telemetry, queues, workers and correlation                     | Implemented locally, [verification limits](docs/daily-progress/day-03.md) |
| 4   | Bounded Gemini investigation and evidence grounding                        | Implemented locally, [verification limits](docs/daily-progress/day-04.md) |
| 5   | Runtime guard, human approval and reliability evaluations                  | [Implemented and measured](docs/daily-progress/day-05.md)                 |
| 6   | Vue dashboard, streaming and investigation visualization                   | [Implemented and tested](docs/daily-progress/day-06.md)                   |
| 7   | CI, deployment, benchmarks and release                                     | [v0.1.0 verification](docs/daily-progress/day-07.md)                      |
