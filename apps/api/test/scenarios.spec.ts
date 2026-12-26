import { scenarios, simulate } from '../src/modules/simulations/scenarios';

const detectedAt = new Date('2026-01-01T00:00:00Z');

it.each(scenarios)('reproduces the %s timeline relative to detection', (scenario) => {
  const first = simulate(scenario, detectedAt);
  const replay = simulate(scenario, new Date(detectedAt));
  expect(replay).toEqual(first);
  expect(first.title).toMatch(/^\[Simulated\]/);
  const times = first.observations.map((item) => item.observedAt.getTime());
  expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
  for (const time of times) {
    expect(time).toBeGreaterThanOrEqual(detectedAt.getTime() - 600_000);
    expect(time).toBeLessThan(detectedAt.getTime());
  }
  const later = simulate(scenario, new Date(detectedAt.getTime() + 60_000));
  expect(later.observations.map((item) => item.observedAt.getTime())).toEqual(
    times.map((time) => time + 60_000),
  );
});

it('places a checkout deployment between a healthy baseline and a spike', () => {
  expect(simulate('DEPLOYMENT_REGRESSION', detectedAt).observations).toMatchObject([
    { type: 'METRIC', metadata: { metric: 'http_5xx_percent', value: 0.2 } },
    { type: 'DEPLOYMENT', metadata: { sha: expect.stringMatching(/^[0-9a-f]{40}$/) } },
    { type: 'LOG', metadata: { code: 'HTTP_500' } },
    { type: 'METRIC', metadata: { metric: 'http_5xx_percent', value: 18 } },
  ]);
});

it('records the pool limit decrease before saturation and a timeout', () => {
  expect(simulate('POOL_EXHAUSTION', detectedAt).observations).toMatchObject([
    { type: 'METRIC', metadata: { metric: 'db_pool_utilization_percent', value: 40 } },
    { type: 'CONFIGURATION', metadata: { key: 'db_pool_size', before: 40, after: 10 } },
    { type: 'METRIC', metadata: { metric: 'db_pool_utilization_percent', value: 100 } },
    { type: 'LOG', metadata: { code: 'DB_POOL_TIMEOUT' } },
  ]);
});

it('links the failed job and pipeline to the same revision', () => {
  const observations = simulate('CI_FAILURE', detectedAt).observations;
  const sha = observations[0]?.metadata.sha;
  expect(sha).toMatch(/^[0-9a-f]{40}$/);
  const failure = { sha, status: 'failed', pipelineId: expect.stringMatching(/^\d+$/) };
  expect(observations).toMatchObject([
    { type: 'COMMIT', metadata: { sha } },
    { type: 'PIPELINE', metadata: { ...failure, jobId: expect.stringMatching(/^\d+$/) } },
    { type: 'PIPELINE', metadata: failure },
  ]);
  expect(observations[1]?.metadata.pipelineId).toEqual(observations[2]?.metadata.pipelineId);
  expect(observations[2]?.metadata).not.toHaveProperty('jobId');
});
