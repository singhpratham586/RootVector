# Investigate a completed correlation report

Start with a local preview. You can inspect exactly which observations are eligible before deciding whether to use Gemini. No model call runs during startup, simulation, correlation or preview.

## 1. Prepare a local incident

Follow the [local setup](../../README.md#start-locally). If upgrading from Day 3 on the host, run `pnpm db:generate` and `pnpm db:migrate` before restarting `pnpm dev`. For Docker, rebuild the API with `docker compose up -d --build --wait api`. Leave `GEMINI_ENABLED=false` for the preview.

Run this example in a second PowerShell window with the worker enabled. Change the port if your local API uses a different one.

```powershell
$api = 'http://127.0.0.1:3000/api/v1'
$project = Invoke-RestMethod "$api/projects" -Method Post -ContentType 'application/json' -Body '{"name":"Investigation lab"}'
$receipt = Invoke-RestMethod "$api/projects/$($project.id)/simulations" -Method Post -ContentType 'application/json' -Body '{"scenario":"POOL_EXHAUSTION"}'
$incident = "$api/incidents/$($receipt.incidentId)"
$report = "$incident/correlations/$($receipt.runId)"
for ($i = 0; $i -lt 30; $i++) {
  $run = Invoke-RestMethod $report
  if ($run.status -ne 'PENDING') { break }
  Start-Sleep -Seconds 1
}
if ($run.status -ne 'COMPLETED') { throw 'Check the correlation worker and run status' }
$preview = Invoke-RestMethod "$report/investigation-preview"
$preview | Select-Object model, providerEnabled, eligible | Format-List
$preview.context.observations | Format-Table ref, type, offsetSeconds, facts
$preview.context.matches | Format-Table rule, refs
```

Expect four observations and two pairs for this simulation. `eligible` means at least two observations survived selection. `providerEnabled` reports local configuration. It cannot confirm the key's validity or available quota.

The only incident data sent to Gemini consists of the `observations` and `matches` arrays. The application sends system instructions and a response schema alongside them. Local evidence IDs remain in `context.references`. A model request omits incident text, log bodies, project and incident IDs, raw GitLab identifiers, commit hashes, author details, private URLs and other unrecognized metadata. The selected metrics and configuration values still represent operational information. Use the preview to decide whether they can be shared.

## 2. Check the provider using only synthetic data

From the repository root, run `pnpm check:investigation` for a local preview of the same pool scenario. This command requires the installed workspace dependencies and generated Prisma client. It reads no incident data and opens no database connection.

For **one live request** using the synthetic sample, set `GEMINI_API_KEY` in your ignored `.env` and run `pnpm check:investigation --live`. This can consume quota. Leave `GEMINI_ENABLED=false` for the server. The check enables inference only inside that one process, sends the sample once, validates the response and prints counts and evidence scores. Each separate invocation with `--live` makes a new request. Skip the live check if you only need the local preview.

## 3. Enable investigations in the API

External inference may use quota or incur charges. Use a local development project and keep the unauthenticated API private. Review [Google's key management instructions](https://ai.google.dev/gemini-api/docs/api-key) before enabling the integration.

1. In the ignored root `.env`, set `GEMINI_API_KEY` privately and `GEMINI_ENABLED=true`. Leave `GEMINI_MODEL=gemini-3.1-flash-lite` or choose `gemini-3.5-flash-lite`. The server accepts only these model names. Never include the key in a request body, source file, command history or screenshot.
2. Restart the host application or recreate the API container. Keep the PowerShell session with the preview variables open. The example below will use that same synthetic report.
3. When ready, request the investigation. Check its status before interpreting any findings.

```powershell
$inputBody = @{ correlationRunId = $receipt.runId } | ConvertTo-Json
$record = Invoke-RestMethod "$incident/investigations" -Method Post -ContentType 'application/json' -Body $inputBody
$record | Format-List id, status, model, failureCode
$record.result.hypotheses | Format-List hypothesis, rationale, evidenceScore, evidenceIds
$record.result.missingEvidence
$stored = Invoke-RestMethod "$incident/investigations/$($record.id)"
(Invoke-RestMethod "$incident/investigations?limit=5").items | Format-Table id, status, createdAt
(Invoke-RestMethod "$incident/evidence").items | Format-Table id, type, title
```

Set `GEMINI_ENABLED=false` and restart when finished. Existing investigation records remain readable.

## 4. Interpret the result

| Status                  | Meaning                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `COMPLETED`             | One to three hypotheses passed structural and citation validation. Read the cited evidence before drawing a conclusion.                                      |
| `INSUFFICIENT_EVIDENCE` | The server skipped inference for fewer than two observations, or the provider gave an explicit reason to abstain. A null model means the decision was local. |
| `RUNNING`               | Another request has already claimed this report. Retrieve the existing investigation by ID.                                                                  |
| `FAILED`                | The attempt failed or the output was rejected. The sanitized `failureCode` identifies the failure class.                                                     |

HTTP 201 means a new record was saved. Check the record's status even on a successful HTTP response. Repeating the POST returns the existing record with HTTP 200 or HTTP 202 while processing. A repeated POST after a RUNNING claim has been abandoned for more than 60 seconds closes it as `INTERRUPTED`. GET requests never spend quota or modify the record.

An unknown or unrelated report returns 404. A pending, failed or inconsistent report returns 409. If an eligible report needs a disabled provider, the service returns 503 without claiming it. An invalid request or additional body field returns 400.

For `PROVIDER_DENIED`, check the configured key and permissions. For `RATE_LIMITED`, review quota. For `TIMEOUT` or `PROVIDER_UNAVAILABLE`, check connectivity and provider availability. `INVALID_RESPONSE` covers malformed, blocked, truncated or ungrounded output. Existing failures are retained. To investigate again, explicitly [request a new correlation run](correlation.md#correlate-an-existing-incident) and preview it first.

## Runtime boundaries

- Each completed report supports one investigation. The unique database claim precedes the external call. Network I/O runs outside the transaction. The server makes at most one request per claim and never follows redirects or automatically retries a model call.
- The [selector](../../apps/api/src/modules/investigations/context.ts) prioritizes verified pairs, fills remaining places with recent eligible observations and sends at most 12 in chronological order. `omitted` counts rows excluded from the supplied snapshot. `truncated` carries the upstream correlation limit flag.
- The [provider](../../apps/api/src/modules/investigations/provider.ts) limits input observations and pairs to 12 KiB, allows 20 seconds, asks for one candidate with at most 2,048 output tokens and reads at most 64 KiB of response data. It supplies no tools.
- The [validator](../../apps/api/src/modules/investigations/grounding.ts) rejects unsupported fields, invalid citations and model-supplied scores. The application records the request and final outcome in the incident audit trail. Investigation does not change the incident's lifecycle or approve any action.
- Review the [scoring example and limitations](../research/day-04-grounding.md). A well-cited explanation can still be incorrect.
