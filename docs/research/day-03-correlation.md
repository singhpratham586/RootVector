# Day 3 · Which observations belong together?

An order request times out while waiting for a database connection. A few minutes earlier, someone reduced the pool size. What else would help you decide whether the change mattered?

## Read the signals

The [correlation rules](../../apps/api/src/modules/correlation/rules.ts) take evidence from one incident. Each signal has an evidence ID, a type, an observation time and structured metadata. Only signals observed within 15 minutes before or after detection qualify. The rules then compare the time **between** two signals.

- A `METRIC` names the `metric` and gives a numeric `value` from 0 to 100. Use `5` for five percent.
- A `CONFIGURATION` change to `db_pool_size` carries that `key` and positive integer limits in `before` and `after`. A timeout `LOG` carries the `code` `DB_POOL_TIMEOUT`.
- A `DEPLOYMENT` identifies a revision by its full `sha` of 40 or 64 hexadecimal characters. A failed `PIPELINE` carries a `sha`, a `pipelineId` and a `status` of `failed`. A failed job uses the same type and adds a `jobId`. Both IDs are decimal strings.

## Five ways to match a pair

| Rule                        | Required observations                                                          | Maximum gap |
| --------------------------- | ------------------------------------------------------------------------------ | ----------- |
| `DEPLOYMENT_5XX`            | A deployment followed by `http_5xx_percent` of at least 5%                     | 10 minutes  |
| `DEPLOYED_REVISION_FAILURE` | A deployment and a failed pipeline with the same SHA                           | 10 minutes  |
| `PIPELINE_JOB_FAILURE`      | A failed pipeline and failed job with the same pipeline ID and SHA             | 10 minutes  |
| `POOL_SIZE_REDUCED`         | A smaller pool limit followed by `db_pool_utilization_percent` of at least 90% | 10 minutes  |
| `POOL_TIMEOUT`              | Pool utilization of at least 90% and a connection timeout                      | 2 minutes   |

“Followed by” requires a strictly later metric. The other three rules accept either order. Each rule returns at most one match with a reason and the two evidence IDs from the latest matching pair.

## Work through a simulated timeout

In the [pool exhaustion simulation](../../apps/api/src/modules/simulations/scenarios.ts), the order service starts with 16 of 40 connections in use. Four minutes before detection, the limit drops to 10. With 90 seconds to go, all 10 connections are busy. Thirty seconds later, an order times out.

The limit change and the 100% reading are 2 minutes 30 seconds apart, so they match `POOL_SIZE_REDUCED`. The same reading and the timeout match `POOL_TIMEOUT`. **Both matches rely on one utilization sample.** Counting them as two independent confirmations would overstate the evidence.

Slow queries or a traffic burst could also have filled the pool. Compare request volume and query duration across the change before recommending a fix. Conversely, a missing utilization sample would leave both rules silent even if the timeout happened. Check the underlying observations before deciding what the matches mean.
