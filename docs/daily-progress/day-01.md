# Day 1 · Backend foundation

**21 December 2026** · Local development milestone

The objective was to make incident recording reliable before adding any external event source. A developer can now connect a service to an incident, append an observation and read back the decisions that changed the incident. The local API has twelve operations. An investigation agent, remote ingestion and deployment are outside this milestone.

## Design and learning material

The [foundation notes](../research/day-01-backend-foundations.md) cover the twenty starting concepts with references to the Node release schedule, Nest injection and validation, Prisma 7, PostgreSQL transactions and index ordering, Redis and Compose. The [walkthrough](../architecture/backend-walkthrough.md) traces an HTTP request and the [practice guide](../research/day-01-practice.md) includes interview questions, viva prompts, debugging exercises and a revision sheet.

| Decision                                                                          | Immediate consequence                                                                                                |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [One modular Nest application](../decisions/001-modular-monolith.md)              | One deployable service with explicit feature boundaries and shared providers.                                        |
| [PostgreSQL and Prisma](../decisions/002-postgresql-and-prisma.md)                | A reviewed SQL migration, enforced foreign keys and transactional history.                                           |
| [Redis readiness](../decisions/003-redis-and-background-jobs.md)                  | A live connectivity check now, with background jobs deferred.                                                        |
| [Zero model execution authority](../decisions/004-zero-ai-execution-authority.md) | The local API rejects client-supplied audit identities. Future recommendations require separate human authorization. |

## What failed during development

- Windows denied directory links in this workspace. A project-local pnpm store and the hoisted layout allowed installation. The host's Node 22 installation stayed in place. A separate Node 26.15.1 runtime ran the checks.
- Nest 12 exposes ES modules. The older TypeScript module resolution mode rejected imports, and Jest initially refused to load the packages. NodeNext resolution and the Node VM module flag allowed the same Nest modules to run in tests.
- A malformed URL could throw during a Zod refinement. Nonthrowing URL parsing now preserves the named configuration error and excludes the value.
- A log test caught Pino promoting an exception message to a message field before redaction. The logger removes the exception before that step. Requests log route templates and explicit fields.
- A TCP connection can open without a Redis reply. The probe shares one pending check and closes a stalled connection after two seconds. A loopback test accepts the connection and deliberately sends no reply.
- Windows denied Docker engine pipe access. Compose configuration validation succeeded. PostgreSQL ran from temporary Windows binaries. The Windows Redis builds could not start in the restricted environment. [Microsoft Garnet](https://github.com/microsoft/garnet) 2.2.15 supplied a local Redis-compatible endpoint for the Node client. This leaves the official Redis image and the complete Docker stack unverified.

## Verification

The test run used Node 26.15.1, pnpm 11.25.0, PostgreSQL 18.7 and Garnet on loopback. A separate `rootvector_test` database received the migration. No database was reset or truncated.

| Feature                                 | Implementation | Test status                           | Evidence                                                                                                                                                                                                   | Remaining limitation                                                                          |
| --------------------------------------- | -------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Workspace and build                     | Implemented    | Passed                                | Frozen install, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`                                                                                                                           | Windows host verification                                                                     |
| Configuration, redaction, status policy | Implemented    | 18 unit tests passed                  | [Foundations suite](../../apps/api/test/foundations.spec.ts) checks all 25 pairs of states, malformed input and redaction                                                                                  | A log allowlist cannot sanitize data already supplied as evidence                             |
| PostgreSQL schema                       | Implemented    | Passed                                | Generate, validate, migrate deploy, migrate status and diff against the live schema. Repeated deploy reported no pending migration.                                                                        | Initial schema only, no upgrade from an older application                                     |
| Projects, incidents, evidence, audit    | Implemented    | Passed                                | [HTTP suite](../../apps/api/test/incidents.e2e.ts) verifies accepted writes, invalid fields, missing parents, UUIDs, sorting, filtering and page bounds                                                    | Local anonymous requests                                                                      |
| Atomic writes and concurrency           | Implemented    | Passed                                | A forced audit failure left zero incidents for the test project. Two competing review updates returned one 200 and one 409 with one audited winner.                                                        | Matching status does not identify a full cycle back to that status                            |
| Health, errors and request logs         | Implemented    | Passed with Redis-compatible endpoint | [Reliability suite](../../apps/api/test/reliability.e2e.ts) exercises PING, stalled sockets, refusal, injected faults, distinct IDs and sanitized logs                                                     | Redis 8 container still needs a direct check                                                  |
| Simulated data                          | Implemented    | Passed                                | Two CLI runs left 3 projects, 10 incidents, 10 evidence records and 34 audit events. Integration test preserved a separate user record. Production mode was rejected against the temporary local database. | Existing fixture incidents are skipped, including their children                              |
| Swagger and manual API flow             | Implemented    | Passed                                | 12 OpenAPI operations, HTTP 200 at `/docs`, PowerShell create, investigate, add evidence and three ordered audit actions                                                                                   | No browser interaction test                                                                   |
| Container infrastructure                | Configured     | Partial                               | `docker compose --env-file .env.example config --quiet` passed. Docker build check could not access the Windows engine pipe.                                                                               | Image build, non-root runtime, health ordering and volume persistence still need a Docker run |

**Total** · 18 unit tests and 35 integration tests passed. The two integration suites exercise the HTTP and reliability rows together. Counts are per test, including parameterized cases. The tests do not establish production capacity, security certification or availability.

## Follow-up with real Redis

The same 18 unit and 35 integration tests passed again with Docker Desktop providing Redis 7.4.11 and a separate Windows PostgreSQL 18.7 test cluster. The Redis client received PONG. A separate exercise against the compiled host API called all twelve routes and verified the final CLOSED status and resolution timestamp directly in the test database. These are repeat checks, so the suite count remains 53.

Another Compose project occupied the standard database ports. The host port settings now let RootVector use 15432 for PostgreSQL and 16379 for Redis while retaining 5432 and 6379 inside the containers. Both default and alternate Compose configurations validated. The full stack with the pinned Redis 8.12.2 image still requires a Docker engine run.

## Before Day 2

On a Docker-capable machine, run the [full stack](../architecture/local-development.md#run-all-three-services-in-docker), check readiness and rerun the integration suite against the published local database and Redis ports. Keep this milestone local. Prepare a disposable GitLab project, identify required read permissions and supported event IDs, and design verified webhook and duplicate handling before accepting external events. No integration secret or external service is needed to use Day 1.
