import { correlate } from '../src/modules/correlation/rules';
import { selectContext } from '../src/modules/investigations/context';
import { groundResponse } from '../src/modules/investigations/grounding';
import { safeReport } from '../src/modules/investigations/guard';
import { type Scenario, simulate } from '../src/modules/simulations/scenarios';

const detectedAt = new Date('2026-01-01T12:00:00Z');
const warmup = 100;
const samples = 1_000;
const fixtures: [Scenario, string, string, string[], number][] = [
  [
    'DEPLOYMENT_REGRESSION',
    'A release may have affected checkout.',
    'The error rate rose after deployment.',
    ['E2', 'E4'],
    100,
  ],
  [
    'POOL_EXHAUSTION',
    'Pool capacity may be insufficient.',
    'Utilization peaked after the pool limit fell.',
    ['E2', 'E3'],
    100,
  ],
  [
    'CI_FAILURE',
    'A failed job may explain the pipeline status.',
    'The job and pipeline share a revision.',
    ['E2', 'E3'],
    75,
  ],
];

console.log('Local replay only', process.version, process.platform, process.arch, {
  warmup,
  samples,
});
console.log('Scenario | p50 (µs) | p95 (µs) | p99 (µs)');
for (const [scenario, hypothesis, rationale, refs, score] of fixtures) {
  const signals = simulate(scenario, detectedAt).observations.map((observation, index) => ({
    ...observation,
    id: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
  }));
  const answer = { hypotheses: [{ hypothesis, rationale, refs }], missingEvidence: [] };
  const elapsed: number[] = [];
  for (let i = -warmup; i < samples; i++) {
    const start = process.hrtime.bigint();
    const matches = correlate(signals, detectedAt);
    const context = selectContext(signals, detectedAt, matches);
    const report = groundResponse(answer, context);
    const allowed = report && safeReport(report);
    const microseconds = Number(process.hrtime.bigint() - start) / 1_000;
    if (!allowed || report?.hypotheses[0]?.evidenceScore !== score) {
      throw new Error('Unexpected replay result for ' + scenario);
    }
    if (i >= 0) elapsed.push(microseconds);
  }
  elapsed.sort((a, b) => a - b);
  const quantiles = [0.5, 0.95, 0.99].map((q) => elapsed[Math.ceil(q * samples) - 1]!.toFixed(1));
  console.log([scenario, ...quantiles].join(' | '));
}
