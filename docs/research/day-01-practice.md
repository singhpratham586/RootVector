# Day 1 practice · Investigating a checkout failure

A customer reports that checkout stalls. You record a SEV2 incident, attach a timeout observation and send the incident for review. Use that case to explain each design choice. Start with the [backend foundations](day-01-backend-foundations.md) and the [data model](../architecture/database-design.md) if a term is unfamiliar.

## 15 interview questions with answers

1. **Why keep projects, incidents and evidence in one application?** They share data and often change together. One process can write an incident and its audit row in one PostgreSQL transaction. Separate services would need a reliable way to coordinate those writes across a network. The cost of today's choice is that the whole API scales and fails together.

2. **How does a request reach the database?** Nest matches the path and method, runs the validation pipes and calls the controller. The controller delegates to a service. The service applies the business rule and calls Prisma. The PostgreSQL driver sends the query over a pooled connection. The returned object becomes JSON.

3. **What does dependency injection buy us?** Nest provides the registered `IncidentsService` to the controller and a database provider to the service. We can substitute a test provider without changing the controller. Shared providers also avoid opening a database pool for every request.

4. **Why validate DTOs when TypeScript is strict?** HTTP clients send arbitrary bytes. TypeScript type checks have finished by the time the request arrives. The runtime DTO decorators reject an unknown severity, a missing project UUID or a blank title.

5. **Can a client claim that a trusted system detected an incident?** The manual creation DTO only accepts `MANUAL` as an explicit source. The service selects writable fields and supplies the audit actor. A local `USER` entry has no verified identity. An evidence source is just a label supplied by the caller.

6. **What is the difference between generating a client and applying a migration?** `pnpm db:generate` creates typed access code. `pnpm db:migrate` applies pending SQL to the configured database. A successful build can coexist with missing tables, so inspect `pnpm db:status` separately.

7. **What does atomicity guarantee here?** A failure while inserting the initial audit entry also rolls back the incident insert. Otherwise there could be an incident with no record of its origin. In Hinglish, _dono writes saath commit hongi, warna dono rollback hongi_.

8. **Why check the status twice during a change?** First, the service checks whether the requested edge is legal. Then the database update includes the previously read status in its condition. If a competing request has already changed that status, the stale update affects zero rows. Only the winner records the decision.

9. **Why does `RESOLVED` sometimes yield HTTP 409 even though it is a valid enum?** A valid value can still be an illegal next state. Resolution requires `AWAITING_REVIEW`. The [transition table](../../apps/api/src/modules/incidents/lifecycle.ts) defines the legal edges. The SQL check separately requires a resolution timestamp for resolved and closed rows.

10. **Why have both detection and creation times?** A developer might enter an incident at 13:00 that started at 12:20. The feed uses detection time so a late report appears with the events it describes. The creation time still tells us when the record entered the database.

11. **Why index `projectId, detectedAt, id` in that order?** The database can narrow the scan to one project and read that project's incidents in time order. The UUID gives a stable order for equal timestamps. A separate time-leading index supports requests across projects.

12. **Why does a list request use a transaction for two reads?** A concurrent insert between fetching rows and counting them could produce a contradictory total. Repeatable Read gives both statements the same snapshot. Two separate page requests can still see different snapshots.

13. **Does `await` prevent races?** It suspends one async function while other requests can run. Two handlers can observe the same old status. The conditional database write protects that decision. CPU-heavy synchronous work would still delay all other handlers.

14. **Why might liveness pass while readiness fails?** The process can answer HTTP even if PostgreSQL or Redis is unavailable. Liveness checks the process. Readiness checks the dependencies. Redis is probed on Day 1. No queue or worker is running yet.

15. **How would you debug a 404 without logging request bodies?** Take the request ID from the error response and find the matching structured log record. Check method, path, status and duration. A correlation ID can group several attempts. Leave query data, headers and evidence content out of shared diagnostics.

## 10 viva questions

Try answering aloud before opening the code. Give one concrete failure case for each answer.

1. Two users read `INVESTIGATING`. One moves the incident through review and back before the other writes. How would you detect a stale client even though the status matches again?
2. What would you inspect if Prisma generation and the migration status both succeeded, but the running API still reported a missing table?
3. Which guarantees would be lost if the application published an audit message to Redis only after committing an incident to PostgreSQL?
4. How could you prove that an audit write failure rolls back the incident without touching a development database?
5. A trace contains two identical observation timestamps and two different UUIDs. What conclusions about event order can the API defend?
6. How would a cursor for newest-first pagination handle equal detection times, and what would happen if the caller changed the project filter?
7. Why might PostgreSQL prefer a sequential scan for `SEV1` on a small table, and which measurements would justify adding a new index?
8. What happens to the database connection budget when four API processes each use their own pool and background work is later introduced?
9. Could an authenticated user still submit misleading evidence metadata? Where should a future investigator establish provenance?
10. If Redis becomes optional for some routes, which failure modes should still make the whole API unready?

## Five debugging exercises

Use a private local development database and synthetic values. Follow the [setup guide](../../README.md) first. Run these PowerShell commands from the repository root. Before applying migrations, confirm that the configured database belongs to this local checkout. Keep the first terminal running.

```powershell
docker compose up -d postgres redis
docker compose ps
pnpm db:status
# Run only if the local database needs the checked-in migration.
pnpm db:migrate
pnpm dev
```

In a second PowerShell terminal, set the base URL once. On Linux the read-only examples work in Bash with `base=http://127.0.0.1:3000/api/v1` and `curl` in place of `curl.exe`. For the JSON writes you can also use [Swagger](http://127.0.0.1:3000/docs).

```powershell
$base = 'http://127.0.0.1:3000/api/v1'
```

### 1. The process responds but a dependency may be unavailable

```powershell
curl.exe -i "$base/health/live"
curl.exe -i "$base/health/ready"
docker compose ps
```

Expect two HTTP 200 responses when healthy. If the first call succeeds and the second returns 503, identify the failing dependency and check its container health. For a host API, check that the URLs use the published loopback ports. For a Compose API, check the service names. If both probes pass, explain which probe you would watch during an outage. Leave healthy services running.

### 2. A lookup fails before the database is queried

```powershell
curl.exe -i "$base/incidents/no-such-id"
$missing = [guid]::NewGuid().ToString()
curl.exe -i "$base/incidents/$missing"
```

Predict each status before sending the request. The malformed value should fail the UUID pipe with 400. A fresh, well-formed UUID should reach the service and return 404 with `INCIDENT_NOT_FOUND`. Match each response's `requestId` to its log entry. Find the boundary in the [controller](../../apps/api/src/modules/incidents/incidents.controller.ts) and [lookup helper](../../apps/api/src/modules/incidents/require-incident.ts).

### 3. A list suddenly returns 400

```powershell
curl.exe -i "$base/incidents?limit=2&limit=3"
curl.exe -i "$base/incidents?limit=101"
curl.exe -i "$base/incidents?limit=2&page=1&sort=desc"
```

The first request repeats a parameter. The second exceeds the maximum. The third should return a page, even if it is empty. Check `items`, `total` and `limit` separately. Inspect the [pagination transform](../../apps/api/src/common/pagination.ts) to explain why coercing every input with `Number()` could accept unintended values.

### 4. A reviewer tries to resolve too early

This creates one clearly labelled practice project and incident. Retain the returned IDs. Only use the new incident for the exercise.

```powershell
$project = Invoke-RestMethod -Method Post -Uri "$base/projects" -ContentType 'application/json' -Body '{"name":"[Simulated] Practice checkout"}'
$body = @{ projectId = $project.id; title = '[Simulated] Checkout stalled'; severity = 'SEV2' } | ConvertTo-Json
$incident = Invoke-RestMethod -Method Post -Uri "$base/incidents" -ContentType 'application/json' -Body $body
$path = "$base/incidents/$($incident.id)"
curl.exe -i "$path/audit"
```

In Swagger, call `PATCH /api/v1/incidents/{id}/status` with the new incident's ID and `{"status":"RESOLVED"}`. Expect 409 and `INVALID_STATUS_TRANSITION`. Fetch `$path` and `$path/audit` again. The incident should still be `DETECTED` and have one creation entry. Repeat the PATCH with `{"status":"INVESTIGATING"}` and confirm that exactly one status entry appears.

### 5. Two reviewers disagree

Use the isolated integration environment described in the README. Keep the test database separate from the local practice database. Run `pnpm test:integration` and locate the competing review test in [incidents.e2e.ts](../../apps/api/test/incidents.e2e.ts).

Trace both PATCH calls from `AWAITING_REVIEW`. One sends the incident back for investigation and the other resolves it. Check that the test expects one 200, one 409 and only one additional audit event. Draw two possible schedules. In one, the losing request reads after the winner commits. In the other, both read before either update. Find which branch of [changeStatus](../../apps/api/src/modules/incidents/incidents.service.ts) handles each conflict. If setup fails, diagnose the test configuration before interpreting the race result.

## One-page revision sheet

| Recall    | Key point                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Scope     | One private local NestJS API. Manual reports and evidence. No authentication, ingestion, investigation agent or execution authority. |
| Path      | `http://127.0.0.1:3000/api/v1` for routes and `/docs` at the server root for Swagger.                                                |
| Request   | Request ID → validation → controller → service → Prisma → PostgreSQL. Match errors to structured logs with `requestId`.              |
| Ownership | Project → incidents → evidence and audit. A foreign key protects each parent link.                                                   |
| Lifecycle | DETECTED → INVESTIGATING → AWAITING_REVIEW → RESOLVED → CLOSED. Review may also return to investigation.                             |
| Safety    | Check the current status in the update. Commit the write and its audit row together. Never trust a client-supplied actor.            |
| Lists     | `projectId`, `status`, `severity`, `sort=asc\|desc`. Page 1 by default, 20 items, 100 maximum. Detection time then UUID.             |
| HTTP      | 200 success, 201 created, 400 invalid input, 404 missing record, 409 conflict, 503 dependency unavailable.                           |
| Probes    | `GET /health/live` checks the process. `GET /health/ready` checks PostgreSQL and Redis.                                              |
| Start     | `docker compose up -d postgres redis` → `pnpm db:status` → apply pending local migrations → `pnpm dev`.                              |
| Verify    | `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm test:integration`, `pnpm build`.                              |
| Stop      | Ctrl+C for the host API. `docker compose stop` stops this project's containers and retains their volumes.                            |

_Pehle request ID se log dhoondo, phir audit trail dekho._ Find the failing request first. Check the stored history to see which change actually committed.
