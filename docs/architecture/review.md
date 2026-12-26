# From hypothesis to human review

A correlation snapshot records which evidence existed at collection time. An operator can write a recommendation that cites one to six distinct observations from that snapshot. Linking a completed investigation is optional. A second credential records a final decision with a reason. No decision changes the incident status, executes instructions or contacts a third party.

## Access

Generate two different random strings of 32–128 letters, digits, underscores or dashes. For example, run `node -p "require('node:crypto').randomBytes(32).toString('hex')"` twice on a private machine. Set `OPERATOR_TOKEN` and `REVIEWER_TOKEN` in a private environment and restart. Distribute each credential to its corresponding role only. Use HTTPS outside loopback. Never put a token in a URL, screenshot or issue.

| Caller                           | Can read                                                                               | Can write                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Guest                            | Health and session, plus public dashboard assets and generated examples when installed | Signed GitLab deliveries only                                                     |
| Operator                         | All incident records and operational endpoints                                         | Project, incident, evidence, correlation, configured investigations and proposals |
| Reviewer                         | All incident records and operational endpoints                                         | Approve or reject a pending proposal once                                         |
| Local development without tokens | All records                                                                            | Development operations except proposals and decisions                             |

`GET /api/v1/session` identifies the bearer role. A missing or malformed credential resolves to guest when access control is enabled. The API rejects partial configuration and requires both credentials in production. Set a credential in the Authorization header on every private request. The signed webhook validates its own signature independently.

This is a single-team deployment. Shared role credentials identify roles only. A person holding both can act as both. Use individual identity, revocation and project-level permissions before handling multi-team production data.

## Walkthrough

First [run a correlation](correlation.md) and retrieve its completed report. In PowerShell set `$base` to the API ending in `/api/v1`, `$incidentId` to the incident UUID and `$run` to that report's run object. Read private tokens from the environment in separate sessions.

```powershell
$operator = @{Authorization = "Bearer $env:OPERATOR_TOKEN"}
$body = @{
  correlationRunId = $run.id
  proposal = 'Compare the affected revision with the last healthy release.'
  evidenceIds = @($run.report.evidenceIds | Select-Object -First 2)
} | ConvertTo-Json
$item = Invoke-RestMethod "$base/incidents/$incidentId/recommendations" -Method Post -ContentType application/json -Headers $operator -Body $body
```

A reviewer retrieves pending items with `GET /incidents/:id/recommendations`. Choose a proposal by ID after reading its evidence. Send a decision of `APPROVED` or `REJECTED` and a reason of up to 500 characters.

```powershell
$reviewer = @{Authorization = "Bearer $env:REVIEWER_TOKEN"}
$body = @{decision = 'APPROVED'; reason = 'The two observations justify a manual comparison.'} | ConvertTo-Json
Invoke-RestMethod "$base/recommendations/$proposalId/review" -Method Post -ContentType application/json -Headers $reviewer -Body $body
```

Each write and its audit entry share a transaction. A conditional update from PENDING ensures only the first decision succeeds. A racing or repeated decision returns 409. An invalid evidence ID returns 400.

## Limits of screening

The server validates the output structure, checks references, computes the score and rejects suspicious instructions, markup and credential patterns. Failed provider text is discarded. Guard patterns can miss unsafe advice or block benign phrases. Reviewers should check the underlying observations. Screened text remains untrusted data.

See the [evaluation and replay timing](../research/day-05-evaluation.md) and [OWASP REST guidance](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).
