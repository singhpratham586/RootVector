# Incident history and GitLab events in PostgreSQL

A project describes the affected service. An incident records one disruption. Evidence records what someone observed. An audit entry records what the application did. A log excerpt about a timeout belongs in evidence. The fact that someone attached the excerpt belongs in the audit trail.

```mermaid
erDiagram
    Project ||--o{ Incident : experiences
    Project ||--o{ GitLabEvent : receives
    Incident ||--o{ Evidence : collects
    Incident ||--o{ AuditLog : records
    Incident ||--o{ CorrelationRun : requests
    CorrelationRun ||--o| Investigation : informs
    GitLabEvent |o--o{ Evidence : supplies

    Project {
        uuid id PK
        varchar name
        text description
        timestamptz createdAt
        timestamptz updatedAt
    }
    GitLabEvent {
        uuid id PK
        uuid projectId FK
        varchar gitlabOrigin
        bigint gitlabProjectId
        varchar deliveryId
        bytea payloadDigest
        GitLabEventKind kind
        bigint pipelineId
        bigint jobId
        varchar jobName
        varchar stage
        varchar status
        varchar ref
        varchar sha
        timestamptz signedAt
        timestamptz receivedAt
    }
    Incident {
        uuid id PK
        uuid projectId FK
        varchar title
        text description
        IncidentSeverity severity
        IncidentStatus status
        IncidentSource source
        timestamptz detectedAt
        timestamptz resolvedAt
        timestamptz createdAt
        timestamptz updatedAt
    }
    Evidence {
        uuid gitLabEventId FK
        uuid id PK
        uuid incidentId FK
        EvidenceType type
        varchar title
        text content
        varchar source
        varchar externalReference
        jsonb metadata
        timestamptz observedAt
        timestamptz createdAt
    }
    CorrelationRun {
        uuid id PK
        uuid incidentId FK
        uuid correlationId
        CorrelationStatus status
        timestamptz createdAt
        timestamptz nextDispatchAt
        timestamptz finishedAt
        jsonb report
    }
    Investigation {
        uuid id PK
        uuid correlationRunId FK, UK
        uuid correlationId
        InvestigationStatus status
        varchar model
        int policyVersion
        jsonb context
        jsonb result
        varchar failureCode
        timestamptz createdAt
        timestamptz finishedAt
    }
    AuditLog {
        uuid id PK
        uuid incidentId FK
        varchar action
        AuditActorType actorType
        varchar actorId
        jsonb metadata
        timestamptz createdAt
    }
```

## Ownership and storage

- Every child has exactly one parent. The incident points to a project, so evidence does not need a second copy of the project ID. A project can exist before its first incident. The foreign keys alone permit zero audit rows. The create transaction enforces a first entry.
- Native UUIDs allow unrelated writers to create IDs independently. PostgreSQL supplies `gen_random_uuid()` when an ID is omitted. Random IDs trade some B-tree locality for that convenience. Project names and incident titles are labels. Separate services can share a name and a recurring failure can have the same title.
- Names, titles and short references have explicit limits. Descriptions are optional. Observations require content and a source. An external reference is optional because a pasted observation may have no upstream identifier. Only variable evidence attributes and event-specific audit details use optional JSONB. There is no metadata search yet to justify a GIN index.
- Enums bound severity, lifecycle state, incident origin, evidence category and actor category. Adding a value requires a migration. Evidence sources and audit action names can vary independently. The server supplies audit actions and actor fields. A nullable actor ID avoids inventing authenticated identities for local callers. An actor category in the schema grants no permission.
- `timestamptz(3)` stores an instant with millisecond precision, matching JavaScript dates. Display depends on the database session time zone. Use UTC ISO timestamps when comparing logs. `observedAt` and `detectedAt` describe events, while `createdAt` records insertion. A late log can predate the incident. Prisma manages `updatedAt` on projects and incidents. Direct SQL writers must set it themselves.
- Foreign keys restrict parent deletion and key changes. The API offers no delete path and treats evidence and audit entries as append-only. A privileged SQL writer could still change or remove individual rows. Tamper resistance would require restricted database roles and a separate retention strategy.

## Lifecycle and write guarantees

```mermaid
stateDiagram-v2
    [*] --> DETECTED
    DETECTED --> INVESTIGATING
    INVESTIGATING --> AWAITING_REVIEW
    AWAITING_REVIEW --> INVESTIGATING
    AWAITING_REVIEW --> RESOLVED
    RESOLVED --> CLOSED
    CLOSED --> [*]
```

A reviewer can send an investigation back for more evidence. Resolving sets `resolvedAt` and closing preserves it. The [migration](../../apps/api/prisma/migrations/20261221000100_incident_history/migration.sql) adds a SQL check requiring that timestamp in exactly those two states. Keep this constraint when revising the [Prisma schema](../../apps/api/prisma/schema.prisma). A check on the final row cannot tell which state preceded it, so the service validates every transition, including rejecting a repeated state.

Creation writes the incident and its initial audit event atomically. An evidence insert and its audit entry also share a transaction. For a transition the service reads the state, verifies the edge and updates a row only if its state still matches. Two writers racing from DETECTED cannot both append a successful transition. A transaction failure rolls back both the change and the audit entry. A round trip from INVESTIGATING through review and back can make the same state appear twice. See [ADR 002](../decisions/002-postgresql-and-prisma.md) for the limitation.

## GitLab deliveries

A project can receive a job or pipeline observation before anyone opens an incident. The [event migration](../../apps/api/prisma/migrations/20261223090500_gitlab_events/migration.sql) requires positive numeric IDs and a 32-byte digest. Job rows require an ID, name and stage. Pipeline rows leave those three job fields empty. `signedAt` records the signed delivery attempt and `receivedAt` records database receipt. Neither is a reliable time for the actual status change.

PostgreSQL accepts at most one row for a given GitLab origin, numeric project ID and delivery ID. The [receiver](../../apps/api/src/modules/gitlab/gitlab-events.service.ts) tries the insert first, then checks the existing digest and local project if another insert won. A changed payload or binding returns 409. A later status update with a different delivery ID is a new observation. See [how retries work](../research/day-02-gitlab.md).

Only selected fields and a SHA-256 digest of the original bytes are persisted. The API cannot replay a complete payload from storage. New projects or GitLab origins do not inherit another binding's event history.

## Correlation runs and collected evidence

A [correlation run](../../apps/api/prisma/migrations/20261223093000_correlation_runs/migration.sql) starts as PENDING. That row also records work due for dispatch. A completed run must have a finish time and a JSON report. A failed run has a finish time and no report. Only pending runs lack a finish time. The report records a bounded snapshot of input IDs, matches, the new import count and whether the selection reached a limit. The JSON references rely on append-only application behavior. PostgreSQL does not enforce foreign keys inside JSON.

When the worker imports a verified observation it sets `Evidence.gitLabEventId`. A unique pair of incident ID and event ID prevents duplicate imports into the same incident. Ordinary user observations and simulation data leave the link null. The collector checks the project and GitLab binding before importing. The [worker walkthrough](correlation.md) explains why repeated queue delivery is safe.

## Investigations

The [investigation migration](../../apps/api/prisma/migrations/20261226070000_investigations/migration.sql) makes `correlationRunId` a unique foreign key. The incident is reached through that run. A second incident ID on the investigation could disagree with its parent. A separate `correlationId` traces the HTTP request that won the claim.

The service saves the bounded input snapshot and the request audit entry together. It releases the database transaction before contacting Gemini. Only a RUNNING row can change to a terminal status. A second transaction records the result or failure and a corresponding audit entry. SQL checks restrict the combinations of finish time, model, JSON result and failure code. A local insufficient-evidence decision has no model name.

The JSON context preserves the local mapping between aliases and the original evidence IDs. The result contains validated explanations or an explicit lack of evidence. The application checks these references against the incident and report. The database cannot assert the meaning of the text. See the [investigation workflow](investigations.md).

## Query patterns

| Read                   | B-tree keys in order                            | Reason                                                                        |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Fetch one record       | Each table's primary key                        | PostgreSQL creates the unique index automatically.                            |
| Global incident feed   | `detectedAt, id`                                | Order newest or oldest first with a stable tie-breaker.                       |
| Incidents in a project | `projectId, detectedAt, id`                     | Seek one project before scanning by time.                                     |
| Incident observations  | `incidentId, observedAt, id`                    | Reconstruct an observation timeline for a single incident.                    |
| Incident history       | `incidentId, createdAt, id`                     | Read events in recording order for one incident.                              |
| GitLab delivery        | `gitlabOrigin, gitlabProjectId, deliveryId`     | Enforce one row per scoped delivery with a unique index.                      |
| GitLab event feed      | `projectId, receivedAt, id`                     | Read observations in reverse receipt order and filter on the current binding. |
| Due correlation work   | `status, nextDispatchAt, id`                    | Claim pending work in order, including expired claims.                        |
| Investigation claim    | `correlationRunId`                              | Look up the report's existing claim and enforce one investigation per report. |
| Incident reports       | `incidentId, createdAt, id`                     | Page through an incident's previous requests.                                 |
| Imported observation   | `incidentId, gitLabEventId` and `gitLabEventId` | Deduplicate imports and support reverse lookups of the event foreign key.     |

Each compound index beginning with a foreign key also supports a lookup by that key alone. A project-leading index cannot provide global time order across all projects. PostgreSQL can scan these indexes backward when both ordering fields reverse together. UUIDs break ties reproducibly but cannot recover a causal ordering within one millisecond.

At this scale PostgreSQL may favor a sequential scan. Start with a sort for the small project catalogue and apply status and severity as filters. Both have few possible values. A rare combination may still warrant an index later. Measure representative rows with `EXPLAIN (ANALYZE, BUFFERS)` on reads before adding write overhead. Offset pages can shift when new incidents arrive and become costly at depth. Consider a cursor on the timestamp and ID pair if that becomes a problem.

## Verifying a local database

Apply the checked-in SQL with `pnpm db:migrate` and inspect migration history with `pnpm db:status`. Generation builds TypeScript bindings separately. On an empty development database, explicitly running `pnpm db:seed` adds three projects, ten incidents, ten observations and 34 audit entries. Each fixture has a stable ID and a fixed UTC timeline. The [seed](../../apps/api/prisma/seed.ts) skips existing IDs and inserts observations and history only for newly created incidents. A second run preserves edits. It will not reconstruct missing history for an existing incident.

Try this read in a local SQL session. It groups simulated incidents by service and status, so a manually created incident will not inflate the counts.

```sql
SELECT p.name, i.status, count(*) AS incidents
FROM "Incident" AS i
JOIN "Project" AS p ON p.id = i."projectId"
WHERE i.source = 'SIMULATOR'
  AND EXISTS (
    SELECT 1 FROM "AuditLog" AS seed
    WHERE seed."incidentId" = i.id AND seed.action = 'INCIDENT_CREATED'
      AND seed."actorId" = 'local-simulator'
  )
GROUP BY p.name, i.status
ORDER BY p.name, i.status;
```

## Future relationships

The following candidates remain outside the current schema.

| Candidate      | Intended relationship and question                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| Recommendation | Belongs to an investigation. Which proposed remedy was reviewed?                                          |
| Approval       | Refers to a recommendation and an authenticated human. Who made the decision and when?                    |
| Deployment     | Belongs to a project. Which revision reached which environment?                                           |
| EvaluationRun  | Groups reproducible checks against fixed investigation cases. Which version and inputs produced a result? |

Relevant PostgreSQL references include [constraints](https://www.postgresql.org/docs/current/ddl-constraints.html), [date and time types](https://www.postgresql.org/docs/current/datatype-datetime.html), [multicolumn indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html) and [index ordering](https://www.postgresql.org/docs/current/indexes-ordering.html).
