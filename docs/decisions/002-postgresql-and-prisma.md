# 002. Keep incident state and audit history in PostgreSQL

Accepted for Day 1.

## Context

The API lists incidents by project, severity, status and detection time. Each
incident may have many evidence items and audit entries. Two requests can try
to move the same incident out of `DETECTED` at almost the same time.

## Problem

How can the API prevent orphan records, lost updates and a history that
describes changes that never happened?

## Decision

Use PostgreSQL for durable state, Prisma Client for typed queries and reviewed
SQL migrations for schema changes. Use foreign keys for ownership and reserve
JSONB for variable metadata. Write the incident and its first audit entry
[atomically](https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions).

For a status change, read and validate the current state in a short transaction.
Include the previously read status in the update condition. If the update
matches no row, report a conflict. Only the successful update may add an audit
entry, and both writes must commit together.

## Alternatives considered

- **Raw SQL through a driver** gives direct control over every statement but
  requires more manual mapping between query results and TypeScript.
- **Embedding history in one document** makes a single incident convenient to
  fetch but couples the current state to an ever-growing history.
- **An unconditional update inside a transaction** makes each request atomic
  yet still lets two readers act on the same stale status.

## Trade-offs

The conditional update relies on PostgreSQL's
[transaction isolation rules](https://www.postgresql.org/docs/current/transaction-iso.html).
Under Read Committed, a waiting update rechecks its condition after another
writer commits. Matching status alone cannot detect a complete round trip back
to the original state. Add a version counter if clients need that guarantee.

## Consequences

Test races and rollback against PostgreSQL. Keep network calls outside database
transactions so a slow external service cannot occupy a pooled connection.
Review migrations separately from generated client types.
