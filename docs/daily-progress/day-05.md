# Day 5 · Review and evaluation

## Engineering goal

Keep model output advisory throughout a human decision. A valid citation tells us where to look. Its presence cannot prove a causal claim.

## What changed

- The investigation path rejects unsafe text even if every citation resolves. The API stores a sanitized failure code.
- An operator can submit a proposal backed by a completed correlation run. A different role reviews it. A conditional write and an audit entry share one database transaction.
- Production startup requires two distinct credentials. Review actions also require explicit credentials in development.
- A deterministic evaluation compares 18 verdicts and four scores with expected values. The timing harness runs 1,000 measured iterations per scenario after warm-up.

## Verification

Applied migration 5 to local PostgreSQL and the integration database. Verified schema validation, migration status, compilation, lint, formatting, unit and integration tests. Integration coverage includes conflicting decisions, mismatched evidence and unsafe provider output. All 18 controlled cases matched. See the [measurements and limitations](../research/day-05-evaluation.md).

## Takeaways

An advisory guard can catch specific unsafe phrases. Keeping execution capabilities out of the workflow limits the effect of phrases it misses. A shared role token cannot establish who held it. The next step is to make the evidence, reasoning and review state visible in the dashboard.

[Review workflow and references](../architecture/review.md)
