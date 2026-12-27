[![RootVector — a signal moves from evidence capture through the queue and rule matches to an operator proposal and independent review](docs/assets/incident-pipeline.svg)](https://rootvector-pqge.onrender.com/)

<p align="center">
  <a href="https://github.com/singhpratham586/RootVector/actions/workflows/verify.yml"><img src="https://github.com/singhpratham586/RootVector/actions/workflows/verify.yml/badge.svg?branch=main" alt="Live verification status on main"></a>
  &nbsp; <a href="https://rootvector-pqge.onrender.com/"><strong>Open demo ↗</strong></a>
  &nbsp; · &nbsp; <a href="#site-overview">Site tour</a>
  &nbsp; · &nbsp; <a href="#inside-an-investigation">Walkthrough</a>
  &nbsp; · &nbsp; <a href="#start-locally">Quickstart</a>
  &nbsp; · &nbsp; <a href="#architecture">Architecture</a>
  &nbsp; · &nbsp; <a href="docs/architecture/local-development.md#use-the-api">API reference</a>
</p>

**RootVector** puts deployments, logs, metrics and failed GitLab jobs on one incident timeline. Follow the citations behind a possible cause, see which observations are missing and record a review decision without executing changes.

## Site overview

[Open the workspace](https://rootvector-pqge.onrender.com/) to see all incidents. Pick any card to explore its timeline and evidence. **All incidents** takes you back to the same search, filters and layout.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/workspace.webp">
  <img src="docs/assets/site-tour.webp" alt="RootVector tour showing the incident overview, project checker, timeline replay, evidence, history and reviews" width="100%">
</picture>

| Where to go                    | What you can do                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **Incidents**                  | Search by title or project. Filter by status and severity, sort by time or switch to list view.        |
| **Check project**              | Look up a public GitHub or GitLab CI result or inspect a local test report.                            |
| **Overview → Signal timeline** | Replay recent events in order. Select a peak to open the underlying log, metric or change.             |
| **Overview → Investigation**   | Compare a hypothesis with its citations, inspect the evidence score and identify missing observations. |
| **Reviews**                    | Read a proposal and its rationale. In a private workspace, operators propose and reviewers decide.     |
| **History**                    | Follow the simulated timeline or inspect an incident’s audit trail in a private workspace.             |
| **Export report**              | Download the selected incident, evidence and analysis as JSON.                                         |

[Still screenshot](docs/assets/workspace.webp) · [Workspace access and roles](docs/architecture/review.md) · [Dashboard guide](docs/daily-progress/day-06.md)

### Check your project

On the [incidents page](https://rootvector-pqge.onrender.com/), choose **Check project**. No workspace token is required.

- **Check link** accepts a public GitHub or GitLab.com repository URL, a GitHub Actions workflow or run, or a GitLab pipeline. Try `https://github.com/singhpratham586/RootVector`. A repository check shows the latest single run on the default branch. Use a specific run URL to inspect a particular build.
- **Import test report** reads one JUnit XML or Jest/Vitest JSON file up to 5 MiB in your browser. You can drop it on the import area. Failed tests include available error messages. Empty or skipped-only runs cannot pass.

The browser requests public CI data directly from the provider without credentials. Results describe the selected run or report. RootVector does not execute repository code. If CI results are private or unavailable, export a test report and import it instead.

Operators can use **Draft incident** on a failed check. Review the description, remove sensitive details and select or create a project before confirming. Only the confirmed draft is saved. Use **Add evidence** for individual observations, then **Run correlation**. For ongoing pipeline and job events, see [GitLab webhook setup](docs/architecture/gitlab-integration.md).

## Inside an investigation

| Demo incident          | What changed                                                        | What to check next                                           |
| ---------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Checkout errors**    | The 5xx rate rose from 0.2% to 18% after a release.                 | Compare orders with and without a tax rate.                  |
| **Orders waiting**     | The pool limit fell from 40 to 10. All ten connections were in use. | Compare query duration and request volume across the change. |
| **Order API pipeline** | A contract test expected a numeric ID and received a string.        | Compare the published schema with the last passing revision. |

### Replay the checkout failure

At **14:28 UTC**, a pricing release reaches checkout. Three minutes later, **90 of 500 requests** return a 5xx error. Did the release cause the spike?

1. Open [Checkout errors after a release](https://rootvector-pqge.onrender.com/#/incidents/INC-1042) and press **Replay**.
2. Select **E2** and **E4** to compare the deployment with the error spike. Open **E3** to see the missing tax rate.
3. Check **Missing evidence**. A trace of the same order on the previous revision could help test the explanation. The score measures citation coverage. Even a score of 100 leaves room for other explanations.

The public demo uses three simulated incidents and hand-written hypotheses. The animated pipeline illustrates the workflow. The **Verify** badge above tracks the actual GitHub Actions run on `main`.

> [!NOTE]
> The free Render service may take a minute to wake up. Its PostgreSQL instance is scheduled to expire on **January 25, 2027**. [Check readiness](https://rootvector-pqge.onrender.com/api/v1/health/ready) or [run locally](#start-locally).

## Architecture

The Vue dashboard, NestJS API and BullMQ worker ship in one Docker image. PostgreSQL holds the incident history and pending work. Redis carries run IDs. If a queue entry disappears, the dispatcher can publish unfinished work again.

```mermaid
flowchart LR
    UI["Vue 3"] <-->|HTTP and SSE| API["NestJS API"]
    GitLab["GitLab"] -->|Signed deliveries| API
    API -->|Opt-in analysis| Gemini["Gemini"]
    API -->|Prisma| PG[("PostgreSQL")]
    PG -->|Pending runs| Dispatcher["Dispatcher"]
    Dispatcher -->|Run IDs| Queue[("Redis")]
    Queue -->|BullMQ| Worker["Worker"]
    Worker -->|Reports| PG
    classDef edge fill:#17151d,color:#fff4ed,stroke:#9e746b
    classDef store fill:#20263c,color:#d7e7ff,stroke:#87a7e6
    classDef compute fill:#321e20,color:#ffcfba,stroke:#ff8865
    class UI,GitLab,Gemini edge
    class PG,Queue store
    class Dispatcher,Worker,API compute
```

| Stage                                              | What happens                                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Capture](docs/architecture/gitlab-integration.md) | Each signed GitLab delivery is stored once. A failed job alone never opens an incident.                                                                 |
| [Correlate](docs/architecture/correlation.md)      | Five rules match observations from 15 minutes before detection to 15 minutes after. Each match cites the evidence pair.                                 |
| [Investigate](docs/architecture/investigations.md) | An explicit, optional Gemini request uses up to 12 structured observations. The server checks citations, screens the text and computes the score.       |
| [Review](docs/architecture/review.md)              | An operator proposes a recommendation with evidence. A separate reviewer approves or rejects it once. The decision and its audit entry commit together. |

[Database design](docs/architecture/database-design.md) · [Service boundaries](docs/decisions/001-modular-monolith.md) · [Model permissions](docs/decisions/004-zero-ai-execution-authority.md)

### Incident lifecycle

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Detected
    Detected --> Investigating
    Investigating --> Review
    Review --> Investigating
    Review --> Resolved
    Resolved --> Closed
    state "Awaiting review" as Review
```

Approving a recommendation leaves the incident status unchanged. An operator must explicitly move it forward. The [dashboard](docs/daily-progress/day-06.md) listens for audit revisions over server-sent events and refreshes the selected incident when it changes.

<details>
<summary><strong>Explore the data model</strong></summary>

```mermaid
erDiagram
    Project ||--o{ Incident : owns
    Project ||--o{ GitLabEvent : receives
    Incident ||--o{ Evidence : contains
    Incident ||--o{ AuditLog : records
    GitLabEvent |o--o{ Evidence : supplies
    Incident ||--o{ CorrelationRun : requests
    CorrelationRun ||--o| Investigation : supports
    CorrelationRun ||--o{ Recommendation : grounds
    Investigation |o--o{ Recommendation : informs
```

[Prisma schema](apps/api/prisma/schema.prisma) · [Database design](docs/architecture/database-design.md) · [Architecture decisions](docs/decisions)

</details>

## Start locally

Use Docker with the Compose plugin. No provider key or GitLab account is needed for the demo.

```sh
git clone https://github.com/singhpratham586/RootVector.git
cd RootVector
```

Copy [`.env.example`](.env.example) to `.env` in the new checkout. Use `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` on Linux or macOS. Replace **every** `replace_with_local_value` with the same private alphanumeric password.

```sh
docker compose up -d --build --wait
docker compose ps
```

Open the [dashboard](http://localhost:3000/), [readiness check](http://localhost:3000/api/v1/health/ready) or [Swagger UI](http://localhost:3000/docs). Stop the stack with `docker compose stop`.

For frontend hot reload, use [host development](docs/architecture/local-development.md#run-the-api-on-your-host) with Node.js 26 and pnpm 11.25.0. Run `pnpm dev:web` alongside `pnpm dev`.

> [!IMPORTANT]
> Keep unauthenticated development on loopback. Shared deployments require distinct operator and reviewer tokens. These credentials identify roles, and the workspace has no tenant isolation. [Configure access](docs/architecture/review.md) before using private data.

## Verify changes

[Live pipeline](https://github.com/singhpratham586/RootVector/actions/workflows/verify.yml) · [Workflow source](.github/workflows/verify.yml) · [Render configuration](render.yaml)

```mermaid
flowchart LR
    Git["PR or push"] --> DB["Migrations"]
    DB --> Check["Check and build"]
    Check --> Tests["Tests and evaluation"]
    Tests --> Browser["Playwright"]
    Browser -->|main only| Deploy["Render"]
    style Deploy fill:#321e20,color:#ffcfba,stroke:#ff8865
```

After [installing dependencies and starting the databases](docs/architecture/local-development.md#run-the-api-on-your-host), run the following from the repository root.

```sh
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

The [v0.1.0 verification report](docs/daily-progress/day-07.md) records **113 unit tests**, **75 integration tests** and **2 browser tests**. The [offline evaluation](docs/research/day-05-evaluation.md) matched all 18 expected outcomes. It tests controlled responses and does not measure live Gemini accuracy.

| I want to…                             | Start here                                                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Configure ports, tokens or providers   | [Environment variables](docs/architecture/local-development.md#environment)                          |
| Reproduce the checks                   | [Local commands and test isolation](docs/architecture/local-development.md#verify-changes)           |
| Create an incident and attach evidence | [PowerShell walkthrough](docs/architecture/local-development.md#try-a-manual-incident-in-powershell) |
| Deploy a private workspace             | [Render setup and recovery](docs/architecture/deployment.md)                                         |
| Follow the implementation              | [Daily reports](docs/daily-progress) · [Research](docs/research) · [Contributing](CONTRIBUTING.md)   |

<details>
<summary><strong>Seven-day build log</strong></summary>

| Day | Scope                                                                      | State                                                                     |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Backend architecture, infrastructure configuration and incident management | Implemented locally, [verification limits](docs/daily-progress/day-01.md) |
| 2   | GitLab REST, authenticated webhooks, event ingestion and idempotency       | Implemented locally, [verification limits](docs/daily-progress/day-02.md) |
| 3   | Simulation, telemetry, queues, workers and correlation                     | Implemented locally, [verification limits](docs/daily-progress/day-03.md) |
| 4   | Bounded Gemini investigation and evidence grounding                        | Implemented locally, [verification limits](docs/daily-progress/day-04.md) |
| 5   | Runtime guard, human approval and reliability evaluations                  | [Implemented and measured](docs/daily-progress/day-05.md)                 |
| 6   | Vue dashboard, streaming and investigation visualization                   | [Implemented and tested](docs/daily-progress/day-06.md)                   |
| 7   | CI, deployment, benchmarks and release                                     | [v0.1.0 verification](docs/daily-progress/day-07.md)                      |

Next steps for a longer-lived deployment include individual user identities, project-level permissions and a database backup plan. The current demo uses shared role credentials and a temporary database.

</details>
