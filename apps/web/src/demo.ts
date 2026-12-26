import { correlate } from '../../api/src/modules/correlation/rules';
import { selectContext } from '../../api/src/modules/investigations/context';
import { groundResponse } from '../../api/src/modules/investigations/grounding';
import { safeReport } from '../../api/src/modules/investigations/guard';
import { simulate, type Scenario } from '../../api/src/modules/simulations/scenarios';

interface Example {
  scenario: Scenario;
  id: string;
  projectId: string;
  time: string;
  status: 'INVESTIGATING' | 'AWAITING_REVIEW' | 'DETECTED';
  hypothesis: string;
  rationale: string;
  refs: string[];
  missingEvidence: string[];
}

// The public examples use authored answers and the same checks as a live report.
function example({
  scenario,
  id,
  projectId,
  time,
  status,
  hypothesis,
  rationale,
  refs,
  missingEvidence,
}: Example) {
  const detectedAt = new Date('2026-12-26T' + time + ':00Z');
  const { title, description, severity, observations } = simulate(scenario, detectedAt);
  const signals = observations.map((observation, index) => ({
    ...observation,
    id: id + '-E' + (index + 1),
  }));
  const matches = correlate(signals, detectedAt);
  const context = selectContext(signals, detectedAt, matches);
  const result = groundResponse(
    { hypotheses: [{ hypothesis, rationale, refs }], missingEvidence },
    context,
  );
  if (!result || !safeReport(result)) throw new Error('Invalid dashboard example for ' + id);

  const correlationRunId = id + '-run';
  const report = { matches, evidenceIds: signals.map((item) => item.id) };
  return {
    incident: {
      id,
      title: title.replace(/^\[Simulated\] /, ''),
      status,
      projectId,
      description,
      severity,
      detectedAt: detectedAt.toISOString(),
    },
    evidence: signals.map((item) => ({ ...item, observedAt: item.observedAt.toISOString() })),
    runs: [{ id: correlationRunId, status: 'COMPLETED' as const, report }],
    investigations: [
      { id: id + '-review', status: 'COMPLETED' as const, correlationRunId, result },
    ],
    recommendations: [],
    audit: [],
  };
}

export const demo = [
  example({
    scenario: 'DEPLOYMENT_REGRESSION',
    id: 'INC-1042',
    projectId: 'checkout-api',
    time: '14:32',
    status: 'INVESTIGATING',
    hypothesis: 'The new pricing code may fail when a tax rate is missing.',
    rationale:
      'A checkout request failed while reading a missing tax rate. Within three minutes of the release, the 5xx rate rose from 0.2% to 18%.',
    refs: ['E1', 'E2', 'E3', 'E4'],
    missingEvidence: [
      'Error rates for orders with and without a tax rate',
      'A trace of the same order on the previous revision',
    ],
  }),
  example({
    scenario: 'POOL_EXHAUSTION',
    id: 'INC-1041',
    projectId: 'orders-api',
    time: '13:46',
    status: 'AWAITING_REVIEW',
    hypothesis: 'The smaller pool may leave too few connections for order requests.',
    rationale:
      'The pool limit fell from 40 to 10. All 10 connections were in use 30 seconds before an order timed out waiting for one.',
    refs: ['E2', 'E3', 'E4'],
    missingEvidence: ['Order volume and query duration across the configuration change'],
  }),
  example({
    scenario: 'CI_FAILURE',
    id: 'INC-1040',
    projectId: 'order-pipeline',
    time: '12:05',
    status: 'DETECTED',
    hypothesis: 'An order ID type mismatch may have stopped the pipeline.',
    rationale:
      'Job 921 expected a numeric ID and received a string. Its pipeline failed at the test stage 30 seconds later.',
    refs: ['E2', 'E3'],
    missingEvidence: [
      'The published order schema',
      'The contract test result on the previous revision',
    ],
  }),
];
