# Day 7 · RootVector v0.1.0

[Open the demo](https://rootvector-pqge.onrender.com) · [Check readiness](https://rootvector-pqge.onrender.com/api/v1/health/ready) · [Verification workflow](https://github.com/singhpratham586/RootVector/actions/runs/51981271356) · [Deployment guide](../architecture/deployment.md)

## Release scope

The web service combines the Vue dashboard, API and queue worker in one Docker container. This allows the demo to run on a free service. Scaling it would also scale worker concurrency. For independent scaling, split the worker into its own process and measure queue delay before adding replicas.

## Verification record

| Feature                  | Implementation                                            | Test result                              | Evidence                                                                                                                                                   | Remaining limits                                                                                                |
| ------------------------ | --------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| API and worker           | NestJS, PostgreSQL, BullMQ, Redis                         | Passed                                   | 113 unit and 75 integration tests. CI starts PostgreSQL 18 and Redis 8.                                                                                    | Windows Docker Engine access was denied. Local integration used native PostgreSQL and Redis.                    |
| GitLab                   | Read-only REST and signed deliveries                      | Local signature and replay checks passed | [Integration report](day-02.md)                                                                                                                            | Private remote project and webhook delivery unverified.                                                         |
| Investigations           | Optional Gemini provider, grounding and text screening    | All 18 controlled cases matched          | [Evaluation and measured timings](../research/day-05-evaluation.md)                                                                                        | No live provider key. Synthetic inputs cannot measure model accuracy.                                           |
| Human review and updates | Separate role credentials, transactional decisions, SSE   | Passed                                   | Two Chrome tests including an operator request, worker correlation and independent approval observed by the first session.                                 | Shared credentials identify roles only.                                                                         |
| Public demo              | Three simulated scenarios, export and evidence inspection | Passed                                   | Chrome loaded the Render URL, changed scenarios and expanded the pool observation. Mobile page width matched a 390px viewport.                             | Hypotheses are authored examples.                                                                               |
| Deployment               | Render Docker service, private PostgreSQL and Key Value   | Passed                                   | Five migrations applied. Public root, liveness and readiness returned 200. Both stores reported up. Anonymous incidents, metrics and Swagger returned 401. | Private writes tested locally and in CI only. Free services can sleep. Free PostgreSQL expires 25 January 2027. |

## Reproduction

Follow the [test commands](../architecture/deployment.md#reproduce-checks-locally) and [workflow](../../.github/workflows/verify.yml). The CPU benchmark measures local computation only. The measurement excludes provider latency, database queries, network and queue delay. Check the deployment dashboard after a release to confirm the live commit. The [Render free tier](https://render.com/docs/free) is appropriate for a temporary portfolio demo.
