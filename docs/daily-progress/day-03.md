# Day 3 · From incident to evidence pairs

A reviewer can now simulate a failure or request a background analysis for an existing incident. PostgreSQL records the request before the API responds. A BullMQ worker collects eligible GitLab failures, compares them with incident evidence and saves the observations behind each match. Reports leave the incident status unchanged.

[Run the PowerShell example](../architecture/correlation.md) · [Study the five rules](../research/day-03-correlation.md) · [Inspect the tables](../architecture/database-design.md)

## Verification on Windows

The checks used Node 26.15.1, pnpm 11.25.0, native PostgreSQL 18.7 and Redis 7.4.11. Integration tests used `rootvector_test` and a separate BullMQ prefix in Redis database 15. The API process hosted the dispatcher and the worker.

| Area                              | Result                     | Evidence                                                                                                                                                                                                                                 |
| --------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencies and build            | Passed                     | Frozen installation, type check, production TypeScript build, lint and formatting. BullMQ 6.9.0 uses the installed node-redis client. The OpenTelemetry SDK exports metrics over the existing HTTP server.                               |
| Database                          | Passed                     | Three migrations applied, Prisma schema validated and no differences found in the live database comparison.                                                                                                                              |
| Unit tests                        | 55 passed                  | Includes scenario timelines, deterministic pair selection, window boundaries, invalid metadata and bounded metric labels.                                                                                                                |
| Integration tests                 | 60 passed twice            | Both runs used the same database. The seed check identifies the ten fixed incidents by their creation audit records so it excludes new simulations.                                                                                      |
| Real worker                       | Passed                     | Pending work survived restarting the app with the worker enabled. A transient processor failure succeeded on retry. A persistent processor error produced a failed report status after three attempts, followed by a successful new run. |
| GitLab delivery through to report | Passed with a local sender | The compiled API received a signed pipeline failure and job failure twice each. With one manual deployment the worker produced two matches. A second run imported zero duplicates. No remote GitLab webhook was used.                    |
| Isolation and limits              | Passed                     | Tests excluded unrelated deliveries and simulated incidents from imports, verified the 50-delivery and 200-observation limits and rejected simulations under production configuration.                                                   |
| Observability                     | Passed                     | The compiled API documented 22 operations and exposed five worker completions during the end-to-end exercise. With Redis unavailable, readiness returned 503, liveness returned 200 and shutdown completed.                              |
| PowerShell walkthrough            | Passed                     | The example ran against the compiled entry point on local port 23001. It returned four observations, two pool matches, and one requested and completed run.                                                                              |
| Docker Compose                    | Configuration only         | Both environment configurations validated. Docker Desktop denied this session access to its engine pipe. The complete Compose stack with the pinned Redis 8.12.2 image remains unverified.                                               |

## Decisions and limits

- Evidence is collected on request. A signed GitLab failure alone never opens an incident. No job trace, pipeline variables or raw webhook body are copied into Redis.
- The same worker handles up to two jobs concurrently. It shares the NestJS process with the API. Background work can recover after restart, but the two components share CPU, memory and process availability.
- The dispatcher may deliver a job more than once. A database lock and unique incident and event pair protect the resulting records. The tests cover restart, duplicate processing and processor errors. They do not simulate every Redis failover or machine crash.
- OpenTelemetry covers metrics. The existing correlation ID links HTTP requests, runs and structured logs. Distributed tracing, a hosted collector and a dashboard are outside this milestone.
- A rule cites two observations that fit a timing or identity condition. The reviewer still evaluates alternative explanations. The project has no automated remediation or model-based investigation at this stage.
