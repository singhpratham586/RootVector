# 001. Run the API as a modular monolith

Accepted for Day 1.

## Context

Projects, incidents and evidence share an investigation history. Adding evidence
requires an existing incident. Changing its status must leave an audit record.
One developer should be able to run and debug the entire request locally.

## Problem

Where should the boundaries go so that an HTTP handler cannot quietly become a
second implementation of the incident lifecycle?

## Decision

Deploy one NestJS API. Group projects, incidents, evidence and health into
[feature modules](https://docs.nestjs.com/modules). Controllers handle HTTP,
[validation pipes](https://docs.nestjs.com/techniques/validation) check incoming
DTOs and services own business rules. The incidents service decides whether a
status change is legal. A shared database provider manages connections.

## Alternatives considered

- **A single set of route handlers** takes less setup but makes it easy to
  duplicate validation and transaction logic when a second caller appears.
- **A service per resource** allows independent releases. Splitting incident
  writes from auditing would also require a reliable cross-service delivery
  protocol and a plan for partial failures.

## Trade-offs

In-process calls and a single database transaction keep failures observable in
one place. All modules share a release, memory budget and failure domain.
Nest's provider visibility helps organize code but cannot enforce ownership of
tables accessed through the shared client.

## Consequences

Keep lifecycle writes in one place and review changes for duplicate paths.
Revisit process boundaries if evidence collection starts competing with HTTP
requests for CPU or requires a different failure and retry policy.
