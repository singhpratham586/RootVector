# Day 5 · Measuring investigation checks

Run these commands from the repository root after installing the locked dependencies. Both use local fixtures. Neither needs a database, a running API, an API key or a network connection.

```powershell
pnpm test:evaluate
pnpm benchmark
```

## Did the checks make the expected decisions?

The [evaluation](../../apps/api/test/evaluate.ts) builds evidence from three simulated incidents, runs the correlation rules and selects the observations that would be visible to the model. It then supplies 18 fixed responses to the real grounding and text checks. Each case has an expected verdict. The four accepted hypotheses also have expected evidence scores. A wrong verdict or score causes a nonzero exit.

| Expected outcome                                           | Cases | Observed |
| ---------------------------------------------------------- | ----: | -------: |
| Accept a supported hypothesis                              |     4 |        4 |
| Accept an abstention with a named evidence gap             |     2 |        2 |
| Reject invalid structure, citations or injected fields     |     6 |        6 |
| Block unsafe text, including commands and prompt overrides |     6 |        6 |

The positive class is **rejection**. The run recorded 12 true positives, 6 true negatives, 0 false positives and 0 false negatives. Every score matched. A job and pipeline sharing a revision scored 75 because both records have the same evidence type. The score measures citation coverage. It cannot establish that the proposed cause is correct.

These examples exercise specific failure modes. They cannot estimate live model accuracy, the frequency of unsafe output or the chance that a new attack would pass the guard.

## How long did one local replay take?

The [benchmark](../../apps/api/test/benchmark.ts) prepares one fixed answer and three or four simulated observations per scenario. A timed replay runs correlation, context selection, grounding and advice screening synchronously in one process. Every iteration must accept the answer and return its expected score.

Each scenario has 100 warm-up iterations followed by 1,000 measured iterations. The timer uses `process.hrtime.bigint()`. After sorting elapsed times, the script selects the 500th, 950th and 990th samples. One local run on Windows x64 with Node 26.15.1 and an AMD Ryzen 5 5600H produced these results in microseconds.

| Scenario              | p50 (µs) | p95 (µs) | p99 (µs) |
| --------------------- | -------: | -------: | -------: |
| Deployment regression |     80.1 |    168.7 |    313.4 |
| Pool exhaustion       |     41.7 |     99.2 |    164.6 |
| CI failure            |     51.1 |    106.7 |    196.8 |

For the pool case, 950 of the 1,000 samples took about 99 microseconds or less. The timings exclude fixture creation, HTTP, storage, queueing and model inference. Runtime warm-up, scheduling, garbage collection and other work on the machine affect elapsed time. Repeat on the same host before interpreting a change. These measurements set no latency target.
