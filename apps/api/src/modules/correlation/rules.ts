import { z } from 'zod';
import type { EvidenceType } from '../../generated/prisma/client';

export type Signal = {
  id: string;
  type: EvidenceType;
  observedAt: Date;
  metadata: unknown;
};

export type Match = { rule: string; reason: string; evidenceIds: string[] };

const minute = 60_000;
export const windowMs = 15 * minute;

const sha = z
  .string()
  .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i)
  .toLowerCase();
const id = z.string().regex(/^[1-9]\d{0,18}$/);
const deployment = z.object({ sha });
const failure = z.object({
  sha,
  status: z.literal('failed'),
  pipelineId: id,
  jobId: id.nullish(),
});
const metric = z.object({
  metric: z.enum(['http_5xx_percent', 'db_pool_utilization_percent']),
  value: z.number().min(0).max(100),
});
const timeout = z.object({ code: z.literal('DB_POOL_TIMEOUT') });
const poolSize = z.object({
  key: z.literal('db_pool_size'),
  before: z.int().positive(),
  after: z.int().positive(),
});

const reasons = {
  DEPLOYMENT_5XX:
    'An HTTP 5xx rate of at least 5% was observed within 10 minutes after deployment.',
  DEPLOYED_REVISION_FAILURE:
    'A deployment and a failed pipeline shared a revision within 10 minutes.',
  PIPELINE_JOB_FAILURE:
    'A failed job and a failed pipeline shared a pipeline ID and revision within 10 minutes.',
  POOL_SIZE_REDUCED:
    'Pool utilization reached at least 90% within 10 minutes after a pool size reduction.',
  POOL_TIMEOUT: 'A pool timeout and utilization of at least 90% were observed within two minutes.',
};
type Rule = keyof typeof reasons;

// Process simultaneous metrics before changes. Only strictly earlier
// deployments and configuration changes qualify for the two ordered rules.
function chronological(a: Signal, b: Signal) {
  return (
    a.observedAt.getTime() - b.observedAt.getTime() ||
    Number(b.type === 'METRIC') - Number(a.type === 'METRIC') ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

// The caller supplies a single incident's evidence. Keep the latest matching
// pair per rule, even if many samples repeat the same observation.
export function correlate(signals: Signal[], detectedAt: Date): Match[] {
  const eligible = signals.filter(
    (signal) => Math.abs(signal.observedAt.getTime() - detectedAt.getTime()) <= windowMs,
  );
  const matches = new Map<Rule, Match>();
  const deployments = new Map<string, Signal>();
  const failedRevisions = new Map<string, Signal>();
  const pipelines = new Map<string, Signal>();
  const jobs = new Map<string, Signal>();
  let deployed: Signal | undefined;
  let reduced: Signal | undefined;
  let busy: Signal | undefined;
  let timedOut: Signal | undefined;

  function pair(rule: Rule, earlier: Signal | undefined, later: Signal, minutes = 10) {
    if (!earlier || earlier.id === later.id) return;
    if (later.observedAt.getTime() - earlier.observedAt.getTime() > minutes * minute) return;
    matches.set(rule, { rule, reason: reasons[rule], evidenceIds: [earlier.id, later.id] });
  }

  for (const signal of eligible.sort(chronological)) {
    const { type, metadata } = signal;
    if (type === 'DEPLOYMENT') {
      const parsed = deployment.safeParse(metadata);
      if (!parsed.success) continue;
      pair('DEPLOYED_REVISION_FAILURE', failedRevisions.get(parsed.data.sha), signal);
      deployments.set(parsed.data.sha, signal);
      deployed = signal;
    } else if (type === 'PIPELINE') {
      const parsed = failure.safeParse(metadata);
      if (!parsed.success) continue;
      const { sha, pipelineId, jobId } = parsed.data;
      const key = sha + '/' + pipelineId;
      if (jobId) {
        pair('PIPELINE_JOB_FAILURE', pipelines.get(key), signal);
        jobs.set(key, signal);
      } else {
        pair('PIPELINE_JOB_FAILURE', jobs.get(key), signal);
        pair('DEPLOYED_REVISION_FAILURE', deployments.get(sha), signal);
        pipelines.set(key, signal);
        failedRevisions.set(sha, signal);
      }
    } else if (type === 'CONFIGURATION') {
      const parsed = poolSize.safeParse(metadata);
      if (parsed.success) reduced = parsed.data.after < parsed.data.before ? signal : undefined;
    } else if (type === 'LOG' && timeout.safeParse(metadata).success) {
      pair('POOL_TIMEOUT', busy, signal, 2);
      timedOut = signal;
    } else if (type === 'METRIC') {
      const parsed = metric.safeParse(metadata);
      if (!parsed.success) continue;
      const { metric: name, value } = parsed.data;
      if (name === 'http_5xx_percent' && value >= 5) {
        pair('DEPLOYMENT_5XX', deployed, signal);
      }
      if (name === 'db_pool_utilization_percent' && value >= 90) {
        pair('POOL_SIZE_REDUCED', reduced, signal);
        pair('POOL_TIMEOUT', timedOut, signal, 2);
        busy = signal;
      }
    }
  }
  return [...matches.values()].sort((a, b) => (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0));
}
