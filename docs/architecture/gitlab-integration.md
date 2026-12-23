# GitLab integration · Local setup and checks

One running API links one RootVector project to one GitLab project. REST reads fetch current information from GitLab. The event list reads signed deliveries stored in PostgreSQL. Fetching pipelines does not populate that list or create incidents.

## 1. Start locally

Use Node 26 and pnpm 11.25.0 from the repository root. Follow the [local setup](../../README.md#start-locally) to prepare the ignored `.env`. If upgrading from Day 1, add the GitLab settings from [the example](../../.env.example) without replacing the database settings. Leave both GitLab IDs and both tokens empty initially.

```powershell
pnpm install --frozen-lockfile
docker compose up -d --wait postgres redis
pnpm db:generate
pnpm db:migrate
pnpm dev
```

Open a second PowerShell window. Adjust the host port if needed. Create a local project once or use an existing project's UUID.

```powershell
$api = 'http://127.0.0.1:3000/api/v1'
Invoke-RestMethod "$api/health/ready"
$project = Invoke-RestMethod "$api/projects" -Method Post -ContentType 'application/json' -Body '{"name":"GitLab demo"}'
$project.id
```

## 2. Try a public project

In a local editor, set these values in `.env` for the public [gitlab-org/gitlab](https://gitlab.com/gitlab-org/gitlab) example. Replace the UUID placeholder with the value from PowerShell. Leave both tokens empty for this example.

```dotenv
GITLAB_BASE_URL=https://gitlab.com
GITLAB_LOCAL_PROJECT_ID=<local-project-uuid>
GITLAB_PROJECT_ID=278964
```

Use a trusted HTTPS origin without a path or trailing slash. For private reads, choose a project you control and set `GITLAB_ACCESS_TOKEN` with the minimum necessary read access. Keep credentials out of shell history and screenshots. Use `docker compose config --quiet` to check configuration without printing expanded secrets.

Restart the host API with Ctrl+C and `pnpm dev`. For an API already running in Compose, use `docker compose up -d --build --wait api` instead. Return to the second window.

```powershell
$link = "$api/projects/$($project.id)/gitlab"
Invoke-RestMethod "$link/project" | Select-Object id, pathWithNamespace
$runs = Invoke-RestMethod "$link/pipelines?status=failed&page=1&limit=5"
$runs.items | Select-Object id, status, ref
if ($runs.items.Count -gt 0) {
  $pipelineId = $runs.items[0].id
  (Invoke-RestMethod "$link/pipelines/$pipelineId/jobs?status=failed").items |
    Select-Object id, name, stage, failureReason
}
```

Check that the returned project ID matches the configured number. CI visibility can restrict access even on a public project. Pipeline and job lists return `items`, `page` and `limit`. Both default to page 1 and 20 items, with a maximum of 100. Filter by `failed`, `success`, `running`, `pending` or `canceled`. Use the pipeline's global `id` for job queries. GitLab excludes retried attempts by default.

## 3. Check signed deliveries

For a local exercise, run `pnpm test:integration` with both database services available and `TEST_DATABASE_URL` pointing to the separate loopback database `rootvector_test`. The [webhook tests](../../apps/api/test/gitlab-webhooks.e2e.ts) generate a temporary key, sign synthetic JSON and submit concurrent retries. This requires no GitLab credentials or inbound network access.

For real deliveries, use a GitLab 19.1 or later project you administer. Replace the public example's mapping with your own project IDs and trusted origin.

1. Keep RootVector on loopback. A remote GitLab server cannot reach your laptop's loopback address. Use an approved private HTTPS ingress reachable by that server, forwarding **only** `POST /api/v1/webhooks/gitlab`. Keep all other paths private. Never open a public tunnel to the unauthenticated API or Swagger.
2. In GitLab, open **Settings → Webhooks**. Configure the private receiver URL, enable pipeline and job events, retain the default JSON payload and keep TLS verification enabled.
3. Generate a [signing token](https://docs.gitlab.com/user/project/integrations/webhooks/#signing-tokens). Store the complete `whsec_` value in `GITLAB_WEBHOOK_SIGNING_TOKEN` in the private environment. Restart the API. A legacy secret token alone cannot authenticate this receiver.
4. Preserve the original body and the `webhook-id`, `webhook-timestamp`, `webhook-signature` and `X-Gitlab-Event` headers. RootVector checks HMAC-SHA256 over the delivery ID, timestamp and original body separated by periods. Keep both clocks synchronized within five minutes.
5. Send a pipeline or job test from GitLab. Update `$link` if you switched local projects. Inspect the newest stored observations.

```powershell
$events = Invoke-RestMethod "$link/events?limit=10"
$events.items | Select-Object id, kind, pipelineId, jobId, status, receivedAt
```

The event page includes `total` and supports `kind=PIPELINE` or `kind=JOB`. Receipt order can differ from status change order. See [delivery semantics](../research/day-02-gitlab.md).

| HTTP       | Webhook outcome                                                           |
| ---------- | ------------------------------------------------------------------------- |
| 201        | First delivery stored. The receipt contains its ID and `duplicate=false`. |
| 200        | Identical retry. Expect the same ID, `duplicate=true` and no extra row.   |
| 204        | Unsupported signed event ignored.                                         |
| 400        | Invalid payload or event header mismatch.                                 |
| 401        | Missing, stale or invalid signature. Check clocks and exact body bytes.   |
| 403        | Signed event belongs to another GitLab project.                           |
| 404        | The configured local project does not exist.                              |
| 409        | Delivery ID reused with changed bytes or a different local project.       |
| 413 or 415 | Body exceeds 1 MiB or the request is not uncompressed JSON.               |
| 503        | Receiver disabled or required storage unavailable.                        |
