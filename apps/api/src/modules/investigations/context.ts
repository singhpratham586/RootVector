import { z } from 'zod';
import { correlate, type Match, type Signal, windowMs } from '../correlation/rules';

const limit = 12;
const sha = z
  .string()
  .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i)
  .toLowerCase();
const id = z.string().regex(/^[1-9]\d{0,18}$/);

// Strip unrecognized fields, including free text, before selecting observations.
const projection = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('LOG'),
    metadata: z.object({ code: z.enum(['HTTP_500', 'DB_POOL_TIMEOUT']) }),
  }),
  z.object({
    type: z.literal('METRIC'),
    metadata: z.object({
      metric: z.enum(['http_5xx_percent', 'db_pool_utilization_percent']),
      value: z.number().min(0).max(100),
    }),
  }),
  z.object({
    type: z.literal('CONFIGURATION'),
    metadata: z.object({
      key: z.literal('db_pool_size'),
      before: z.int().positive(),
      after: z.int().positive(),
    }),
  }),
  z.object({
    type: z.enum(['COMMIT', 'DEPLOYMENT']),
    metadata: z.object({ sha }),
  }),
  z.object({
    type: z.literal('PIPELINE'),
    metadata: z.object({ sha, pipelineId: id, jobId: id.nullish(), status: z.literal('failed') }),
  }),
]);

function aliases(prefix: string) {
  const labels = new Map<string, string>();
  return (key: string) => {
    const label = labels.get(key) ?? prefix + (labels.size + 1);
    labels.set(key, label);
    return label;
  };
}

export function selectContext(signals: Signal[], detectedAt: Date, matches: Match[]) {
  const eligible = [...new Map(signals.map((signal) => [signal.id, signal])).values()]
    .filter((signal) => Math.abs(signal.observedAt.getTime() - detectedAt.getTime()) <= windowMs)
    .sort(
      (a, b) =>
        a.observedAt.getTime() - b.observedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );

  // Reuse the rule engine's vocabulary and require agreement with the saved report.
  // Never pass the report's free-form reasons through to the provider.
  const pairs = correlate(eligible, detectedAt).filter(({ rule, evidenceIds }) =>
    matches.some(
      (match) =>
        match.rule === rule &&
        match.evidenceIds.length === 2 &&
        evidenceIds.every((key) => match.evidenceIds.includes(key)),
    ),
  );
  const preferred = new Set(pairs.flatMap((match) => match.evidenceIds));
  const candidates = eligible.flatMap((signal) => {
    const parsed = projection.safeParse(signal);
    if (!parsed.success) return [];
    const offsetSeconds = (signal.observedAt.getTime() - detectedAt.getTime()) / 1000;
    return [{ key: signal.id, offsetSeconds, ...parsed.data }];
  });
  const chosen = new Set(
    candidates.filter((item) => preferred.has(item.key)).map((item) => item.key),
  );
  for (const item of candidates.toReversed()) {
    if (chosen.size >= limit) break;
    chosen.add(item.key);
  }

  const revision = aliases('R');
  const pipeline = aliases('P');
  const job = aliases('J');
  const refs = new Map<string, string>();
  const observations = candidates
    .filter((item) => chosen.has(item.key))
    .slice(0, limit)
    .map((item, index) => {
      const ref = 'E' + (index + 1);
      refs.set(item.key, ref);
      let facts: Record<string, string | number>;
      if (item.type === 'PIPELINE') {
        const { sha, pipelineId, jobId, status } = item.metadata;
        facts = { revision: revision(sha), pipeline: pipeline(pipelineId), status };
        if (jobId) facts.job = job(jobId);
      } else if (item.type === 'DEPLOYMENT' || item.type === 'COMMIT') {
        facts = { revision: revision(item.metadata.sha) };
      } else {
        facts = item.metadata;
      }
      return { ref, type: item.type, offsetSeconds: item.offsetSeconds, facts };
    });
  const matched = pairs.flatMap(({ rule, evidenceIds }) => {
    const [first, second] = evidenceIds.map((key) => refs.get(key));
    return first && second && first !== second ? [{ rule, refs: [first, second] }] : [];
  });

  // Keep the local evidence lookup separate from the two provider-facing arrays.
  const references: Record<string, string> = Object.fromEntries(
    [...refs].map(([key, ref]) => [ref, key]),
  );
  return {
    observations,
    matches: matched,
    references,
    omitted: signals.length - observations.length,
  };
}
