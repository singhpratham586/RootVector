# Day 2 · Recording a GitLab failure once

Imagine the checkout project's pipeline 804 fails in job 921. RootVector stores the failure, but the connection drops before GitLab receives the response. GitLab tries again. How can RootVector acknowledge both attempts while keeping a single record of that delivery?

## Two ways to learn about a pipeline

**REST** lets RootVector ask GitLab a question on demand. **Webhooks** let GitLab report a change as it happens. A pipeline groups work for a revision. A job is one task in that pipeline, such as running checkout tests.

For an example project with GitLab ID 42, these are upstream [REST v4](https://docs.gitlab.com/api/rest/) requests.

- [Project details](https://docs.gitlab.com/api/projects/) via `GET /api/v4/projects/42` identify the repository.
- [Pipelines](https://docs.gitlab.com/api/pipelines/) via `GET /api/v4/projects/42/pipelines?status=failed` list failed runs.
- [Jobs](https://docs.gitlab.com/api/jobs/) via `GET /api/v4/projects/42/pipelines/804/jobs?scope=failed` narrow the search to failed tasks. GitLab omits retried jobs by default. A single page can also omit results.

RootVector chooses the GitLab server and project from trusted configuration. For private reads, the server sends an [access token](https://docs.gitlab.com/api/rest/authentication/) in the `PRIVATE-TOKEN` header. A separate signing token authenticates incoming webhooks. A webhook can be stored without waiting for a REST request to complete.

## Verify before storing

GitLab made [signing tokens](https://docs.gitlab.com/user/project/integrations/webhooks/#signing-tokens) generally available in 19.1. A sender with the shared key computes an HMAC-SHA256 signature over the delivery ID, timestamp and exact request body, separated by periods. RootVector checks the following conditions.

1. The `webhook-timestamp` is within five minutes of the receiver's clock in either direction. This is RootVector's freshness policy. A badly skewed clock can reject legitimate requests.
2. A supported `v1` value in `webhook-signature` matches the expected signature using a timing-safe comparison. Reformatting JSON before verification would change the signed bytes.
3. The event type agrees with the signed body, and the project ID belongs to the configured local project. Even a valid signature cannot establish that the payload belongs to the intended repository.

The [Standard Webhooks specification](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md) distinguishes the time of a delivery attempt from the original event. A fresh retry can still be a duplicate. That makes a timestamp check and a database uniqueness check complementary.

## Recognize a retry under concurrency

```mermaid
sequenceDiagram
    participant G as GitLab
    participant R as RootVector
    participant P as PostgreSQL
    G->>R: Signed delivery A for failed job 921
    R->>R: Verify signature, time and project
    R->>P: Insert event using unique delivery key
    P-->>R: Stored row ID
    R--xG: 201 response lost
    G->>R: Retry A with fresh signature
    R->>R: Verify again
    R->>P: Attempt same insert
    P-->>R: Key already exists
    R->>P: Read original binding and digest
    R-->>G: 200 with original ID if both match
```

GitLab keeps [`webhook-id` stable across retries](https://docs.gitlab.com/user/project/integrations/webhooks/#delivery-headers). The [schema](../../apps/api/prisma/schema.prisma) makes `(gitlabOrigin, gitlabProjectId, deliveryId)` unique. Two requests could both see an empty table before either writes. PostgreSQL [arbitrates the insert](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT) so only one can store that key.

- **201** means a new delivery was stored.
- **200** means the local project and SHA-256 digest of the raw body match the existing row. This is idempotency. _Request do baar aayi, record ek hi bana._
- **409** flags reuse of the same key with a different body or local project. The original row stays intact. Even a whitespace change produces a different digest.
- **204** acknowledges a verified, unsupported event without adding a row.

The digest supports comparison. Authenticity comes from the signature. Keeping selected fields and a digest limits exposure of CI variables and user details, at the cost of being unable to reconstruct the complete webhook later.

## Arrival order can be misleading

GitLab's [pipeline events](https://docs.gitlab.com/user/project/integrations/webhook_events/#pipeline-events) carry status in `object_attributes.status`. [Job events](https://docs.gitlab.com/user/project/integrations/webhook_events/#job-events) use `object_kind: build`, `build_id`, `pipeline_id` and `build_status`. The same job may produce several valid deliveries.

Suppose a delayed `running` notification arrives after `failed`. Each has its own delivery ID, so both observations belong in the history. The later arrival does not prove that the job restarted. Use REST to check the current state. A failed CI job alone also does not establish that customers experienced an incident.
