# Day 1 walkthrough · Follow one incident

Start with [the setup guide](../../README.md#start-locally). Then use the [PowerShell exercise](local-development.md#try-a-manual-incident-in-powershell) in a second terminal. Keep the API logs visible. The investigation below follows the same three writes.

## 1. A service fails

Imagine checkout has a connection pool with ten slots. All ten are busy and a request times out. Record “Pool exhausted” as an incident. The timeout is an observation. A connection leak is only one possible explanation. A slow query can also hold every connection. Keeping the observation separate leaves room to investigate both possibilities.

A **project** tells us which service is affected. An **incident** tracks the disruption. An **evidence item** records the timeout. An **audit entry** says when a person recorded it. Those four concepts map directly to tables. An incident changes over time, while its earlier evidence and audit events remain available.

## 2. Read the repository in execution order

Paths in the first table start at the repository root.

| Location                                                                             | Why open it                                                                                                                                                                        |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`                              | The root forwards commands to the API, fixes the package manager, defines the hoisted dependency layout and locks transitive versions. A frozen install must agree with this lock. |
| `.env.example`, `.gitignore`, `.dockerignore`                                        | Provide local placeholders and keep credentials, builds and dependency trees out of Git and the image context.                                                                     |
| `docker-compose.yml`, `apps/api/Dockerfile`                                          | Define service names, ports, health checks, storage and how to build and start the service.                                                                                        |
| `eslint.config.mjs`, `.prettierrc.json`, `.editorconfig`, `.gitattributes`           | Check imports and mistakes, standardize formatting and keep LF line endings across operating systems.                                                                              |
| `apps/api/package.json`, `tsconfig.json`, `tsconfig.build.json` in the API directory | Define runtime dependencies, build and test scripts, strict checking and the source-only build. Decorator metadata lets Nest identify injected classes at runtime.                 |
| `apps/api/prisma.config.ts`, `apps/api/prisma/`                                      | Configure the CLI. The schema defines the models, migrations create database objects, and the seed fills an existing schema on demand.                                             |
| `apps/api/test/`, `apps/api/jest.config.cjs`                                         | Separate unit tests from HTTP integration tests. Test preparation checks its destination and applies the same SQL as development.                                                  |
| `docs/`                                                                              | Read architecture for how things work, decisions for trade-offs, research for fundamentals and daily progress for the actual verification record.                                  |

The next paths start at [apps/api/src](../../apps/api/src).

| File or folder                                                        | Responsibility                                                                                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.ts`                                                             | Load environment, validate before listening, create the Nest application, enable shutdown hooks and start the HTTP listener.                                  |
| `app.module.ts`                                                       | Assemble configuration, health, projects, incidents and evidence into one Nest dependency graph.                                                              |
| `configure-app.ts`                                                    | Install the URL prefix, request middleware, CORS, global validation, exception filter and Swagger. Tests call this same function.                             |
| `config/load-env.ts`, `environment.ts`, `config.module.ts`            | Read the root file with Node, check the shape with Zod and share the validated values through a provider. Existing process settings take precedence.          |
| `common/middleware/request-logging.ts`, `common/logging.ts`           | Create IDs, measure elapsed time and write bounded Pino events.                                                                                               |
| `common/filters/http-exception.filter.ts`, `common/error-response.ts` | Translate failures to a safe HTTP contract and describe it for Swagger.                                                                                       |
| `common/pagination.ts`, `common/validation.ts`                        | Reuse page bounds, offset math, response shape, timestamps and optional-field checks across controllers.                                                      |
| `database/client.ts`, `database.service.ts`, `database.module.ts`     | Build the Prisma PostgreSQL adapter, share one pool, query the incident table for readiness and disconnect during shutdown.                                   |
| `generated/prisma/`                                                   | Local client output generated by `pnpm db:generate`. Regenerate after a schema edit. Keep it out of Git.                                                      |
| `modules/projects/`                                                   | Create and look up services. Multiple services may have the same display name. Use UUIDs for references.                                                      |
| `modules/incidents/`                                                  | Own incident queries, transitions, resolution time and audit reads. `lifecycle.ts` is a pure policy function. `require-incident.ts` handles a missing parent. |
| `modules/evidence/`                                                   | Check incident ownership, append the observation and audit the new evidence ID.                                                                               |
| `modules/health/`                                                     | Probe process and dependencies separately. `redis.service.ts` owns a dedicated Redis probe connection.                                                        |

In each resource module, `*.module.ts` registers dependencies, `*.controller.ts` maps HTTP routes, `*.dto.ts` declares allowed request fields and response documentation, and `*.service.ts` combines business rules with typed database operations. There is no generic repository wrapper. Prisma already exposes a typed persistence API and the service needs to control the transaction boundary.

## 3. Trace POST /api/v1/incidents

```mermaid
sequenceDiagram
    participant U as Local caller
    participant N as Nest HTTP pipeline
    participant S as IncidentsService
    participant P as Prisma and PostgreSQL
    U->>N: projectId, title, severity
    N->>N: request ID, body parsing, validation
    N->>S: create(validated DTO)
    S->>P: Begin transaction and find project
    alt Project exists
        S->>P: Insert DETECTED incident
        S->>P: Insert INCIDENT_CREATED audit event
        alt Both writes succeed
            P-->>S: Commit
            S-->>N: Saved incident
            N-->>U: 201 and request ID
        else Audit write fails
            P-->>S: Roll back incident
            N-->>U: Safe error with request ID
        end
    else Unknown project
        S-->>N: PROJECT_NOT_FOUND
        N-->>U: 404 and request ID
    end
```

1. Middleware creates a unique request ID. It accepts a UUID correlation header or uses the new request ID. Keep the response header for debugging.
2. Nest selects the controller's route. Pipes validate route parameters and the DTO before calling the controller method. A malformed UUID is a 400. A well-formed ID can still be missing, which is a 404.
3. The global pipe rejects undeclared fields. A client cannot set `actorType`, force a resolved status or claim GitLab ingestion. The service enumerates database fields explicitly. _Jo fields allowed hain, sirf wahi save hongi._
4. Nest supplies a shared database provider through the service constructor. The Prisma client translates the typed operations into SQL via the pg driver. The pool lends a connection for the transaction.
5. The callback returns only after the insert and audit write succeed. If either fails, PostgreSQL rolls back both. _Dono writes saath commit hongi, warna dono rollback._
6. The response includes the saved record. Middleware records status, elapsed milliseconds and a route template. The request body, query and authorization header stay out of the log.

## 4. What if two reviewers disagree?

Consider two requests that read AWAITING_REVIEW. One chooses RESOLVED. The other requests INVESTIGATING. Both transitions are legal from that starting state. A plain update by ID can let both succeed.

The service uses `updateManyAndReturn` with the ID **and the observed status**. PostgreSQL checks that condition on the row being written. Once one transaction commits, a waiting update can match zero rows. The loser receives 409 and contributes no audit entry. If it starts after the winning commit, lifecycle validation can reject it earlier. The [race test](../../apps/api/test/incidents.e2e.ts) checks both cases through their shared outcome.

A status match cannot detect a complete cycle back to the same status. A future explicit revision counter could distinguish those cases. For lists, repeatable-read transactions keep the count and rows consistent within one response. A second page request starts a new snapshot.

## 5. Operate the storage layer

- `pnpm db:generate` reads the schema and produces client code. It can run without a database.
- `pnpm db:validate` checks the schema. `pnpm db:migrate` applies pending SQL files and records their history in `_prisma_migrations`. The initial migration includes a database check for the resolution timestamp.
- `pnpm db:status` compares migration history. For an explicit model comparison, run `pnpm --filter @rootvector/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. Also review handwritten SQL constraints directly.
- `pnpm db:seed` inserts stable simulated IDs. It skips existing projects and incidents, so rerunning it does not undo edits. It also does not repair missing children of an existing incident.

Inspect a running Compose database with this command in PowerShell or Linux.

```sh
docker compose exec postgres psql -U rootvector -d rootvector
```

Inside psql, inspect the columns and read a short timeline.

```sql
SET TIME ZONE 'UTC';
SELECT p.name, i.id, i.title, i.status, i."detectedAt"
FROM "Incident" i JOIN "Project" p ON p.id = i."projectId"
ORDER BY i."detectedAt" DESC, i.id DESC LIMIT 10;

SELECT i.title, a.action, a."actorType", a."createdAt"
FROM "AuditLog" a JOIN "Incident" i ON i.id = a."incidentId"
ORDER BY a."createdAt" DESC, a.id DESC LIMIT 15;
```

Use `\d "Incident"` to inspect constraints and `\q` to exit. Use `docker compose exec redis redis-cli ping` for an independent PONG check. The container names resolve on the Compose bridge. From PowerShell use the host ports in the root environment file.

## 6. Read failures without exposing incident data

A Pino request record contains a timestamp, severity, request and correlation IDs, HTTP method, route, status, duration and an abort indicator. The exception filter emits a separate event keyed by the same IDs. It maps expected database and domain failures to stable codes and excludes raw database errors. An unknown fault produces a generic 500. Use a local debugger for stack inspection.

The liveness handler answers without making network calls. Readiness runs the table query and Redis PING concurrently with deadlines. A peer that accepts TCP but stops replying must release its connection so a future check can recover. On shutdown Nest closes the server and invokes provider cleanup. Redis is used only for probes. There are no queued jobs to drain.

| Symptom                            | First check                                                       | Next step                                                                     |
| ---------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Invalid configuration              | Read the setting names in the startup event                       | Supply missing fields or fix the URL scheme. A CORS origin has no path.       |
| Missing generated client           | Look for `apps/api/src/generated/prisma`                          | Run `pnpm db:generate` before compilation or tests.                           |
| Connection refused                 | Run `docker compose ps`                                           | Check ports and whether you used a container hostname in a host process.      |
| Database login fails after an edit | Check which volume is attached                                    | Reconcile the local URL with the existing role. Preserve the volume.          |
| 200 live, 503 ready                | Read the listed dependency and run `pnpm db:status` or Redis PING | Start the missing service or apply a reviewed pending migration.              |
| 400 on create                      | Compare the body with Swagger                                     | Check required fields, enum spelling, extra keys, UUIDs and timezone offsets. |
| 409 on update                      | Fetch the incident and audit trail                                | Re-evaluate the desired next state against the latest saved status.           |
| Port already occupied              | Check for a host API and a Compose API                            | Stop one or choose a free host port and adjust your client.                   |
| Jest rejects ES modules            | Check `node --version` and the command used                       | Use Node 26 with the workspace scripts so the VM module flag is present.      |

## 7. Why these dependencies?

| Packages                                                                 | Reason and cost                                                                                                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@nestjs/common`, `core`, `platform-express`, `reflect-metadata`, `rxjs` | Decorators, injection container, HTTP adapter and Nest runtime contracts. More conventions to learn, fewer bespoke request plumbing decisions.                     |
| `@nestjs/swagger`                                                        | Derive OpenAPI from route and model annotations. Keep examples and decorators aligned with runtime validation.                                                     |
| `class-validator`, `class-transformer`, `zod`                            | Decorator-based request validation fits Nest DTOs. A separate Zod schema checks environment strings before startup. Two libraries cover different boundaries.      |
| `prisma`, `@prisma/client`, `@prisma/adapter-pg`, `pg`                   | Versioned SQL and generated types plus a PostgreSQL pool. The driver also prepares the separate test database. Regenerate after schema changes.                    |
| `redis`                                                                  | Maintained Node client for actual protocol checks. Requiring it for readiness adds a dependency even before queues arrive.                                         |
| `pino`                                                                   | Structured JSON, levels and field redaction. Code must still choose safe fields.                                                                                   |
| `typescript`, `tsx`, `@types/*`                                          | Strict compiler and external type declarations. Run small seed and test setup scripts directly with tsx. Compile the Nest runtime with tsc for decorator metadata. |
| `@nestjs/testing`, `jest`, `ts-jest`, `supertest`                        | Override providers, run typed tests and send real HTTP requests through the configured Nest application. Integration needs live services.                          |
| `eslint`, `@eslint/js`, `typescript-eslint`, `prettier`                  | Separate code diagnostics from formatting and detect import mistakes with decorator metadata enabled.                                                              |

## 8. Before Day 2

Prove the manual flow first. Read the [trade-offs](../decisions/001-modular-monolith.md), practice tracing a request ID and inspect an audit entry. Then identify a disposable GitLab project, review the events and permissions actually needed, decide how to validate a webhook and choose a stable delivery identifier for duplicate handling. Decide which fields can contain secrets before persisting a payload. No GitLab secret belongs in the Day 1 environment.

Continue with [the interview, viva, exercises and revision sheet](../research/day-01-practice.md) or check the [actual verification results](../daily-progress/day-01.md).
