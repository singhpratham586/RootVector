# Day 4 · What does a citation prove?

Suppose an order service times out. The connection pool was reduced before the timeout. A reviewer needs to know which observations support a proposed explanation and which questions remain unanswered.

## Follow one report

```mermaid
sequenceDiagram
    participant U as Reviewer
    participant A as RootVector
    participant P as PostgreSQL
    participant G as Gemini
    U->>A: Preview a completed report
    A->>P: Read evidence IDs from this incident and report
    A-->>U: Show selected facts and local alias map
    U->>A: Request investigation
    A->>P: Claim report and audit the request
    alt Eligible and enabled
        A->>G: Structured facts and rule pairs
        G-->>A: Structured hypothesis candidates or gaps
        A->>A: Check citations and calculate scores
    else Fewer than two eligible observations
        A->>A: Record an evidence gap locally
    end
    A->>P: Save outcome and audit together
    A-->>U: Return the saved investigation
```

The [Gemini REST endpoint](https://ai.google.dev/api/generate-content) accepts a response schema. RootVector describes a small object with `hypotheses` and `missingEvidence`. Each hypothesis has text, a rationale and a list of local aliases. The [structured output guide](https://ai.google.dev/gemini-api/docs/structured-output) describes the supported JSON Schema subset. Schema conformance alone cannot establish whether an explanation is correct. RootVector validates the returned data again with Zod, checks citations against the exact selected observations and calculates coverage independently.

## Example using the simulated pool incident

The observations below come from the [synthetic pool timeline](../../apps/api/src/modules/simulations/scenarios.ts). The explanations are illustrative and do not represent a live Gemini response.

| Alias | Time relative to detection | Observation                              |
| ----- | -------------------------- | ---------------------------------------- |
| E1    | −480 s                     | Pool utilization was 40%.                |
| E2    | −240 s                     | Pool size changed from 40 to 10.         |
| E3    | −90 s                      | Utilization reached 100%.                |
| E4    | −60 s                      | A database connection request timed out. |

A smaller pool could explain why requests started queuing. The configuration change and the utilization sample support that possibility. Slower queries could also have held connections longer. To distinguish these explanations, compare query durations and request volume before and after the change.

## Score the citations

Policy version 1 awards 25 points for each of the first two distinct cited observations, another 25 for citing at least two evidence types and another 25 for citing both members of a verified correlation pair. The score is capped at 100. Repeating a reference invalidates the response. Multiple pairs add the pair bonus only once.

| Citations | Distinct observations | Different types | Full pair | Total |
| --------- | --------------------- | --------------- | --------- | ----- |
| E3        | 25                    | 0               | 0         | 25    |
| E1 and E3 | 50                    | 0               | 0         | 50    |
| E1 and E4 | 50                    | 25              | 0         | 75    |
| E2 and E3 | 50                    | 25              | 25        | 100   |

**A score of 100 measures citation coverage.** It gives no probability that the explanation is true. E2 and E3 might be coincidental. Two rule matches may share a single sample. A model may cite a real fact that does not logically support its claim. Only a reviewer can decide whether an explanation fits the evidence.

## Why one attempt?

If the application loses its connection after sending a request, the provider might already have processed it. An automatic retry could use quota twice. A unique claim per correlation report keeps simultaneous submissions from creating duplicate attempts. The trade-off is that a failed or interrupted investigation stays failed. A new attempt starts with a fresh correlation report. This also keeps the original evidence selection available for review.

The [setup guide](../architecture/investigations.md) covers the limits and error codes. The [execution authority decision](../decisions/004-zero-ai-execution-authority.md) explains why the investigation can return advice but cannot perform a repair.
