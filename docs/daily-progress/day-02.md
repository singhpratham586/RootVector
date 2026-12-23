# Day 2 · GitLab pipeline and job events

RootVector can look up a linked GitLab project and record signed webhook deliveries. A failed build can be investigated without automatically declaring a production incident.

## Follow a failed job through the backend

1. **Read from GitLab.** The [binding](../../apps/api/src/modules/gitlab/gitlab.binding.ts) checks the local project UUID. The [REST client](../../apps/api/src/modules/gitlab/gitlab.client.ts) reads only the configured remote project. It validates each record and selects the response fields before returning them. Changing a URL parameter cannot direct the access token to another GitLab server.
2. **Receive a change.** The [webhook verifier](../../apps/api/src/modules/gitlab/webhook.ts) checks the original signed bytes, delivery ID and timestamp. It checks that the signed job belongs to the configured project. The event header by itself cannot prove who sent it.
3. **Record it once.** The [event service](../../apps/api/src/modules/gitlab/gitlab-events.service.ts) inserts a small observation into PostgreSQL. If GitLab retries after losing the response, the database enforces the unique delivery key. A matching retry receives the original row ID. A different body under the same key gets 409.
4. **Inspect history.** The events endpoint reads stored rows in receipt order. Two updates about the same job can have different delivery IDs. Keep both to explain the sequence and check current status with REST if they arrived out of order.

See the [Windows setup guide](../architecture/gitlab-integration.md), [database design](../architecture/database-design.md) and [retry example with a sequence diagram](../research/day-02-gitlab.md).

## Verification on Windows

The compiled NestJS API ran on loopback with Node 26.15.1, native PostgreSQL 18.7 and an existing Docker Redis 7.4.11 service. Tests used a separate `rootvector_test` database. Redis was used for connectivity checks. PostgreSQL enforces delivery uniqueness.

| Check                                      | Result             | Evidence and limits                                                                                                                                                                                                                                         |
| ------------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript, lint and build                 | Passed             | `pnpm typecheck`, `pnpm lint` and `pnpm build` succeeded.                                                                                                                                                                                                   |
| Database                                   | Passed             | Prisma validated the schema. Both migrations were applied and a live schema comparison reported no differences.                                                                                                                                             |
| Unit tests                                 | 40 passed          | Configuration, logging, incident transitions and the REST client with controlled responses, including timeouts and invalid upstream data.                                                                                                                   |
| Integration tests                          | 51 passed          | HTTP requests and database writes, dependency failures, project isolation, signed pipeline and job payloads, replay handling and all 17 documented operations in OpenAPI. Four concurrent copies produced one 201 and three 200 responses with the same ID. |
| Public GitLab REST                         | Passed             | The compiled API read [gitlab-org/gitlab](https://gitlab.com/gitlab-org/gitlab) without credentials. One run returned three failed pipelines and one failed job for pipeline `3237972154`. These are observations from a changing project.                  |
| Local signed delivery                      | Passed             | Three concurrent requests using one delivery ID returned 201, 200 and 200. The events API and a PostgreSQL count each showed one record. A request with altered bytes returned 401. The sender was a local script using a temporary signing key.            |
| Docker Compose                             | Configuration only | `docker compose config --quiet` succeeded for the example and local environments. This session could not access the Docker Desktop engine pipe. The complete stack with the pinned Redis 8.12.2 image remains unverified.                                   |
| Private GitLab project and remote delivery | Pending            | No private token, remotely configured webhook or externally reachable receiver was used.                                                                                                                                                                    |

## Operational limits

- GitLab settings default to disabled. Each running instance accepts a single project mapping. The receiver requires a GitLab signing token. A legacy secret header alone is rejected.
- The REST client uses a five-second timeout, rejects redirects and limits decoded responses to 2 MiB. Use smaller pages if a project returns unusually large responses. The receiver accepts uncompressed JSON up to 1 MiB.
- Only the webhook endpoint authenticates its caller. Keep the management API and Swagger on a trusted local interface. Never paste credentials into incidents or test payloads.
- Processing ends when PostgreSQL stores the delivery. Correlation, background workers and automatic incident creation are outside this milestone.
