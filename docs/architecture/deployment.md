# Run RootVector on Render

## Topology

The [Blueprint](../../render.yaml) defines one public Docker web service and two internal stores in Singapore. The same process serves the Vue assets, the Nest API and the BullMQ worker. A single origin lets the browser use relative API URLs. Render supplies the port and public URL. The server uses that URL as its CORS origin when no override is set.

The web service runs Prisma migrations before starting. Readiness checks both dependencies. The worker claims pending work from PostgreSQL and sends it to the Redis-compatible queue. The free queue has no durable disk. Pending database records let the dispatcher retry missing work after the process wakes up.

## First deployment

1. Create a Blueprint from the repository's main branch. Review the plan for the three free resources. Confirm the database and queue both have empty external allow lists. Avoid adopting an existing database.
2. After sync, open the public service URL. The root shows three synthetic examples. Check `GET /api/v1/health/ready` for both stores and confirm anonymous `GET /api/v1/incidents` returns 401.
3. In the web service's Environment settings, retrieve the generated operator and reviewer values privately. Give each person only their own role credential. In **Workspace access**, paste the value alone. A refresh clears it. Rotate a compromised token in Render and redeploy.
4. Create a project and incident from the operator session. Add observations, request correlation, and cite evidence in Reviews. In a separate browser session sign in as reviewer. Inspect the proposal and record a reason. Verify the decision appears in History. The incident lifecycle remains independent.

The provider and GitLab integrations are disabled until explicitly configured. Never paste tokens into evidence. Keep credentials out of the frontend build and use the private API for operational records.

## Limits and recovery

[Free web services](https://render.com/docs/free) can sleep after 15 minutes of inactivity. Processing pauses while asleep. Free PostgreSQL expires 30 days after creation and has no managed backups. Use synthetic data only. Export investigations before expiration. A JSON export preserves a reading copy only.

The workflow runs on pull requests and pushes to main. Render can wait for successful checks when the Git provider is linked. Verify the deployed revision after each release. If an update fails, check the service events and build logs, then inspect readiness. Restore a previously verified application revision only if it supports the current database schema. Use a forward migration to repair schema problems. Never reset the deployed database as part of a rollback.

## Reproduce checks locally

Use the settings in the README. Install the locked dependencies and generate Prisma first. Run integration tests before browser tests to migrate the disposable test database. Browser tests require local PostgreSQL and Redis. They launch a separate server on port 23917 with temporary credentials and use Redis database 15. Run them separately from other test processes.

```powershell
pnpm db:generate
pnpm db:validate
pnpm db:migrate
pnpm db:status
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm test
pnpm test:integration
pnpm test:evaluate
pnpm benchmark
pnpm exec playwright install chromium
pnpm test:browser
```

For an installed Chrome browser set `$env:BROWSER_CHANNEL='chrome'` instead of installing Chromium.

[Blueprint fields](https://render.com/docs/blueprint-spec) · [Private networking](https://render.com/docs/private-network) · [Health checks](https://render.com/docs/health-checks) · [Playwright](https://playwright.dev/docs/intro)
