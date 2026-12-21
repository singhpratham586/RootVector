# Contributing to RootVector

Use the [local development instructions](README.md#start-locally). Keep changes focused on an existing capability or discuss a new boundary before splitting out services.

## Working on the API

1. Create a topic branch from the current main branch. Check the working tree before editing.
2. Keep the HTTP contract in controllers and DTOs. Put lifecycle rules and transaction boundaries in services. Inject the existing database provider.
3. Add a failure case alongside the success case. Reproduce database behavior in the integration suite, including any effect on the audit trail.
4. Run `pnpm format`, inspect the diff and run the [verification commands](README.md#verify-changes).
5. Explain behavior changes, migration risks, test commands and any unverified assumptions in the pull request.

## Database changes

Edit `apps/api/prisma/schema.prisma` and generate a new migration against a dedicated local development database. Review the SQL before applying it. Check constraints, query patterns, existing rows and the effect of a failed deployment. Never reset a shared database or edit an already applied migration. If tooling requests a reset, stop and investigate drift.

Use `pnpm db:generate` to rebuild the typed client, `pnpm db:migrate` to apply reviewed pending migrations and `pnpm db:status` to check history. Include the schema and SQL in the same change. Exclude generated client files and build output.

## Protect investigation data

Use invented data for tests, issues, screenshots and examples. Keep credentials, real incident logs, environment files and generated artifacts out of Git. Avoid logging arbitrary exception messages and do not trust actor fields from a request. Keep future model recommendations separate from human authorization.
