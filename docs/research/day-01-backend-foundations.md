# Day 1 · From incident report to durable history

Imagine the checkout service stops acquiring database connections. A developer opens an incident, attaches a log excerpt, then starts an investigation. What must still be true if the process crashes halfway through, two people click at once or Redis is offline?

```mermaid
flowchart LR
    Caller -->|POST /api/v1/incidents| HTTP[Request ID and timing]
    HTTP --> V[Validate input]
    V --> C[Incidents controller]
    C --> S[Incidents service]
    S --> P[Prisma and pg pool]
    P --> T[(PostgreSQL transaction)]
    T --> I[Incident]
    T --> A[AuditLog]
    R[Readiness] --> P
    R --> D[(Redis PING)]
```

## Organizing the process

1. **Modular monolith.** One application is deployed together. Inside it, a module groups the code that owns a capability. Projects identify the affected service. Incidents own lifecycle decisions. Evidence stores observations. Health probes infrastructure.
2. **Why this boundary?** Separate microservices could scale ingestion and reporting independently. They would also need network contracts, retries, monitoring and a plan for partial failure between services. With one database we can save an incident and its first audit entry in a single transaction. One process has a shared failure domain and scales as a whole. Revisit that cost when there is measured pressure.
3. **Dependency injection.** A class declares what it needs in its constructor. Nest's container looks up each token and supplies the registered instance. The incident service can ask for a database provider without opening its own pool per request. A test can supply a failing provider under the same token.
4. **Modules, controllers and providers.** A module registers controllers and providers and decides what other modules can import. A controller translates a route into a method call. A provider is a managed object such as a service. The controller reads the requested status. The service decides whether the transition is legal.
5. **DTOs and pipes.** A data transfer object defines the allowed input, for example a title, project UUID and severity. TypeScript disappears at runtime. Nest's validation pipe transforms incoming values into class instances, checks decorators and rejects undeclared fields. Rejecting `actorType` prevents someone assigning themselves a trusted identity. The service still selects the stored fields explicitly.

See Nest's guides to [modules](https://docs.nestjs.com/modules), [injection](https://docs.nestjs.com/providers), [request processing](https://docs.nestjs.com/faq/request-lifecycle) and [validation](https://docs.nestjs.com/techniques/validation).

## Making a write reliable

6. **ORM.** An object-relational mapper connects application objects to relational tables. A typed query catches many field mistakes before running. Raw SQL gives finer control for complex reports. Both require understanding the database's execution plan.
7. **Prisma and PostgreSQL.** A Prisma model describes fields and relations. Generation produces a typed client. At runtime the client uses a PostgreSQL driver adapter to send queries through a pool. PostgreSQL checks constraints, controls concurrent access and stores the result. Generating a client alone creates no tables.
8. **Migrations.** A migration is a versioned change to database structure. Commit the SQL, review it and apply pending changes in order. A fresh database can then acquire the same schema. After a migration is shared, make the next correction in a new migration. A seed supplies example rows independently.
9. **Indexes.** Think of a sorted directory. For a project's newest incidents, a B-tree on project ID, detection time and ID lets PostgreSQL locate the project and walk entries in order. ID breaks ties. Every extra index takes disk and adds write work. Use query plans before indexing every filter.
10. **ACID.** Atomicity means a failed audit write rolls the incident back. Consistency means declared rules such as foreign keys survive the transaction. Isolation determines what competing transactions can observe. A conditional update checks the expected status while writing to prevent two conflicting decisions being recorded as successful. Durability means PostgreSQL retains an acknowledged commit across a crash under its normal durability settings. It still needs backups.
11. **Pooling.** Opening a connection has a cost. A bounded pool lends connections to requests and reuses them. Ten processes each allowed ten connections can ask the database for a hundred. Set timeouts and keep transactions short, especially before adding slow external calls.

Read [Prisma 7 configuration](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Prisma Migrate](https://www.prisma.io/docs/orm/v7/prisma-migrate), [node-postgres pooling](https://node-postgres.com/features/pooling), and PostgreSQL on [transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html), [isolation](https://www.postgresql.org/docs/current/transaction-iso.html) and [multicolumn indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html).

## Operating the API

12. **Redis.** An in-memory data store can coordinate short-lived work across processes. Day 1 checks connectivity with PING. Later a job queue can use Redis. PostgreSQL remains the record of investigations. Requiring Redis for readiness makes an outage visible even while some SQL routes still work.
13. **Message queues.** A producer hands a job to a queue. A worker can pick it up after the HTTP request ends. Retrying a failed evidence fetch helps recover from timeouts but can duplicate records. A future consumer will need a stable event key and idempotent writes. No worker runs today.
14. **Structured logging.** JSON records have named fields. Search for requests with a status of 503 and compare durations without parsing prose. Record method and route, omit bodies, credentials and query strings. Operational logs can expire. An audit row belongs to the durable incident history.
15. **Correlation IDs.** A request ID distinguishes one HTTP attempt. A validated correlation ID can connect a retry or later related requests. Neither proves who sent the request. Copy the returned request ID into a bug report to find the matching failure.
16. **Docker Compose.** One file describes services, networks, health checks and volumes. On the host, a published port is reached via loopback. In a container, localhost points back to that same container. Use Compose DNS names such as `postgres` and `redis` there. Named volumes outlive replacement containers.
17. **Liveness and readiness.** Liveness asks whether the process can still respond. Readiness asks whether it can use its dependencies. If Redis stops, expect live 200 and ready 503. Restarting every API process would do little to repair Redis.
18. **API versioning.** The prefix `/api/v1` gives clients an explicit contract. An incompatible pagination format could justify a later v2. Supporting two versions costs maintenance, so prefer compatible additions when possible.
19. **Constraints.** A foreign key prevents an incident pointing at a missing project even if a second writer bypasses the HTTP API. Non-null columns require essential values. Restricting deletion protects history. A valid status enum alone cannot tell whether a change from the previous state was legal.
20. **Async Node.js.** When a service awaits a query, its continuation pauses while the event loop can handle other requests. Independent probes can run concurrently. CPU-heavy synchronous code still blocks this loop. Two requests can both read DETECTED before either writes, even with one JavaScript thread. That is why concurrency protection belongs at the database write.

References: [Redis client](https://redis.io/docs/latest/develop/clients/nodejs/connect/), [BullMQ jobs and retries](https://docs.bullmq.io/patterns/idempotent-jobs), [Pino redaction](https://github.com/pinojs/pino/blob/main/docs/redaction.md), [Compose networking](https://docs.docker.com/compose/how-tos/networking/), [startup order](https://docs.docker.com/compose/how-tos/startup-order/), [health probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/), [Nest versioning](https://docs.nestjs.com/techniques/versioning), [constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) and [Node's event loop](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick).

## Compatibility decisions

Checked 21 December 2026 against the [Node release schedule](https://github.com/nodejs/Release#release-schedule), [pnpm compatibility table](https://pnpm.io/installation), [Nest migration guide](https://docs.nestjs.com/migration-guide), [Prisma requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements) and [typescript-eslint support](https://typescript-eslint.io/users/dependency-versions/). The npm registry's published engine and peer ranges are a second check.

- Use active LTS Node 26 and the installed pnpm 11.25.0 line with a frozen lockfile. Match Nest core, platform and testing packages at 12.7.4. [Swagger 12](https://registry.npmjs.org/@nestjs/swagger/12.1.3) targets Nest 12.
- Keep TypeScript on 6.0.3. [ts-jest](https://registry.npmjs.org/ts-jest/29.4.15) supports Jest 30 and requires TypeScript below 7. The selected linter and Swagger versions also accept 6.0.
- Keep the Prisma CLI, adapter and generated client on 7.10.1 together. The CLI's latest tag pointed to an 8 release candidate during inspection. Use a stable matching set. Verify client generation, migrations and real queries separately.
- PostgreSQL 18 and Redis 8 have official container images. Pin image versions and review upgrades explicitly, especially PostgreSQL major changes to data directories. See [PostgreSQL image](https://hub.docker.com/_/postgres) and [Redis image](https://hub.docker.com/_/redis).
