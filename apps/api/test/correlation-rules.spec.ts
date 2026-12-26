import { correlate, type Signal, windowMs } from '../src/modules/correlation/rules';

const detected = new Date('2026-01-01T00:00:00Z');
const minute = 60_000;
const sha = 'a'.repeat(40);

function signal(id: string, type: Signal['type'], offset: number, metadata: unknown): Signal {
  return { id, type, observedAt: new Date(detected.getTime() + offset), metadata };
}

const deploy = signal('deploy', 'DEPLOYMENT', -10 * minute, { sha });
const errors = signal('errors', 'METRIC', 0, { metric: 'http_5xx_percent', value: 5 });
const smaller = signal('smaller', 'CONFIGURATION', -3 * minute, {
  key: 'db_pool_size',
  before: 40,
  after: 10,
});
const busy = signal('busy', 'METRIC', -2 * minute, {
  metric: 'db_pool_utilization_percent',
  value: 90,
});
const timeout = signal('timeout', 'LOG', 0, { code: 'DB_POOL_TIMEOUT' });
const failed = { status: 'failed', pipelineId: '58', sha };
const pipeline = signal('pipeline', 'PIPELINE', 0, failed);
const job = signal('job', 'PIPELINE', -minute, { ...failed, jobId: '91', sha: sha.toUpperCase() });

it('matches an elevated error rate strictly after a deployment up to ten minutes later', () => {
  expect(correlate([errors, deploy], detected)).toMatchObject([
    { rule: 'DEPLOYMENT_5XX', evidenceIds: ['deploy', 'errors'] },
  ]);
  for (const offset of [-10 * minute - 1, 0, 1]) {
    const other = signal('change', 'DEPLOYMENT', offset, { sha });
    expect(correlate([errors, other], detected)).toEqual([]);
  }
});

it('limits both members of a close pair to the detection window', () => {
  expect(windowMs).toBe(15 * minute);
  for (const offset of [-windowMs, windowMs]) {
    const at = (ms: number) => new Date(detected.getTime() + ms);
    const sample = { ...busy, observedAt: at(offset) };
    const alert = { ...timeout, observedAt: at(offset) };
    expect(correlate([sample, alert], detected)).toHaveLength(1);
    alert.observedAt = at(offset + Math.sign(offset));
    expect(correlate([sample, alert], detected)).toEqual([]);
  }
});

it('reports each pool observation pair in time order, including a timeout before a sample', () => {
  expect(correlate([busy, timeout, smaller], detected)).toMatchObject([
    { rule: 'POOL_SIZE_REDUCED', evidenceIds: ['smaller', 'busy'] },
    { rule: 'POOL_TIMEOUT', evidenceIds: ['busy', 'timeout'] },
  ]);
  const after = { ...busy, observedAt: new Date(detected.getTime() + minute) };
  expect(correlate([after, timeout], detected)).toMatchObject([
    { rule: 'POOL_TIMEOUT', evidenceIds: ['timeout', 'busy'] },
  ]);
  const tooLate = { ...timeout, observedAt: new Date(detected.getTime() + 1) };
  expect(correlate([busy, tooLate], detected)).toEqual([]);
});

it('ignores low utilization and a pool decrease superseded by an increase', () => {
  const restored = signal('restore', 'CONFIGURATION', -2.5 * minute, {
    key: 'db_pool_size',
    before: 10,
    after: 40,
  });
  expect(correlate([smaller, restored, busy], detected)).toEqual([]);
  const low = { ...busy, metadata: { metric: 'db_pool_utilization_percent', value: 89.9 } };
  expect(correlate([smaller, low, timeout], detected)).toEqual([]);
});

it('requires matching revisions and pipeline IDs for job failures, regardless of receipt order', () => {
  expect(correlate([pipeline, deploy, job], detected)).toMatchObject([
    { rule: 'DEPLOYED_REVISION_FAILURE', evidenceIds: ['deploy', 'pipeline'] },
    { rule: 'PIPELINE_JOB_FAILURE', evidenceIds: ['job', 'pipeline'] },
  ]);
  const later = { ...job, observedAt: new Date(detected.getTime() + minute) };
  expect(correlate([pipeline, later], detected)).toMatchObject([
    { rule: 'PIPELINE_JOB_FAILURE', evidenceIds: ['pipeline', 'job'] },
  ]);
  for (const invalid of [
    { pipelineId: '59' },
    { sha: 'b'.repeat(40) },
    { status: 'running' },
    { jobId: '99' },
  ]) {
    expect(
      correlate([job, { ...pipeline, metadata: { ...failed, ...invalid } }], detected),
    ).toEqual([]);
  }
});

it('ignores malformed signals and never copies unknown metadata into the reason', () => {
  for (const value of [null, '99', -1, 4.99, 101, Infinity, NaN]) {
    const metric = { ...errors, metadata: { metric: 'http_5xx_percent', value } };
    expect(correlate([deploy, metric], detected)).toEqual([]);
  }
  const untrusted = { ...deploy, metadata: { sha, note: 'private-value' } };
  expect(JSON.stringify(correlate([untrusted, errors], detected))).not.toContain('private-value');
  expect(correlate([{ ...job, metadata: null }, pipeline], detected)).toEqual([]);
});

it('keeps only the latest pair per rule and breaks time ties deterministically without mutating inputs', () => {
  const repeated = Array.from({ length: 100 }, (_, index) => ({
    ...errors,
    id: 'sample-' + index,
  }));
  const signals = [timeout, pipeline, ...repeated, smaller, busy, deploy, job, deploy, errors];
  const initial = [...signals];
  const result = correlate(signals, detected);
  expect(signals).toEqual(initial);
  expect(result).toEqual(correlate([...signals].reverse(), detected));
  expect(result).toHaveLength(5);
  const rate = result.find((match) => match.rule === 'DEPLOYMENT_5XX');
  expect(rate?.evidenceIds).toEqual(['deploy', 'sample-99']);
  for (const match of result) expect(new Set(match.evidenceIds).size).toBe(2);
});
