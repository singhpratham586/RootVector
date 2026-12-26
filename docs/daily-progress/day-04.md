# Day 4 · Bounded investigations

RootVector now creates an advisory investigation from a completed correlation report. A local preview shows the observations and matched pairs before any external request. Each hypothesis must cite the evidence it uses. Application code scores citation coverage and records the outcome without changing the incident status.

[PowerShell walkthrough](../architecture/investigations.md) · [Scoring example](../research/day-04-grounding.md) · [Database design](../architecture/database-design.md)

## Verification on Windows

The API ran on Windows with Node 26.15.1, pnpm 11.25.0, PostgreSQL 18.7 and Redis 7.4.11. The automated suite uses a separate PostgreSQL database and a dedicated BullMQ prefix in Redis database 15. Provider tests replace the network transport with controlled responses. They never require a live key.

| Check                                  | Result                          | Evidence                                                                                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript, lint, formatting and build | Passed                          | `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm build`.                                                                                                                                                                                                  |
| Database                               | Passed                          | Four migrations applied to the local development and integration databases. Prisma validation and comparison against the live development schema passed.                                                                                                              |
| Unit tests                             | 87 passed                       | Input selection and aliasing, scoring, duplicate claims in output, invented citations, abstentions, transport limits, blocked responses and sanitized errors.                                                                                                         |
| Integration tests                      | 69 passed                       | HTTP and database behavior, real queue processing, request racing, audit entries, cross-incident rejection, replay, invalid provider responses and disabled mode.                                                                                                     |
| Compiled API                           | Passed with controlled provider | The synthetic pool incident produced four observations. The preview made no model request. A controlled response yielded one hypothesis with a citation score of 100. Replay returned the same record with one total call to the stub. Swagger exposed 26 operations. |
| PowerShell example                     | Passed offline                  | The compiled entry point on port 23001 returned four observations and two pairs. With the provider disabled, POST returned 503 and created no investigation.                                                                                                          |
| Synthetic command                      | Passed with controlled provider | `pnpm check:investigation` produced an offline preview. A separate run with the transport replaced in memory verified the response checks without using a key or contacting Gemini.                                                                                   |
| Live Gemini                            | Pending                         | No live API key was available in the local environment during verification. No claims of live output quality or provider availability have been made.                                                                                                                 |
| Docker Compose                         | Configuration only              | Example and local configuration checks passed. Full startup of the pinned Compose stack remains unverified.                                                                                                                                                           |

## What the result establishes

- A pending or unrelated report cannot send evidence to the model. Unrecognized metadata and free-form evidence content are excluded from the selected input.
- The server accepts one candidate per response and at most three hypotheses. Invalid output fails the entire investigation. A valid abstention reports the missing observations.
- A duplicate submission reuses the original investigation. After a crash an abandoned claim can be finalized as interrupted on a later POST without another inference.
- A real citation establishes where the observation came from. It cannot demonstrate causation or ensure the explanation is correct. Human review remains necessary.
- This milestone does not add an execution path, approval workflow, dashboard or benchmark suite.
