# 003. Check Redis readiness and defer background jobs

Accepted for Day 1.

## Context

Manual incident writes finish in a PostgreSQL transaction. Future evidence
collection may involve slow external APIs, rate limits and retries that outlast
an HTTP request.

## Problem

How should local development reveal a broken Redis connection before the first
worker exists? Which data must remain available after a Redis outage?

## Decision

Run Redis alongside PostgreSQL. Readiness requires a successful Redis
[`PING`](https://redis.io/docs/latest/commands/ping/) and a database check.
Liveness checks the API process independently. PostgreSQL owns incidents,
evidence and audit history. Day 1 has no queues, workers or cache.

## Alternatives considered

- **Defer Redis entirely.** This reduces local resource use but postpones
  testing network configuration and dependency failures.
- **Use PostgreSQL as a job queue.** Enqueueing in the incident transaction is
  attractive. Claiming jobs, recovering stalled work and scheduling retries
  would need their own design.

## Trade-offs

Readiness is deliberately strict. A Redis outage makes the API unready even
when PostgreSQL can still accept manual writes. A successful ping confirms a
round trip and says nothing about worker progress or queue durability.

## Consequences

Before introducing BullMQ, design
[idempotent jobs](https://docs.bullmq.io/patterns/idempotent-jobs) and review
[Redis persistence and eviction](https://docs.bullmq.io/guide/going-to-production).
Account for the crash window between committing an incident and publishing a
job. A transactional outbox is one option if missing a job is unacceptable.
