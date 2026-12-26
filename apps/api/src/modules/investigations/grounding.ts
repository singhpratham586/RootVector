import { z } from 'zod';
import type { selectContext } from './context';

type Context = ReturnType<typeof selectContext>;
const aliases = Array.from({ length: 12 }, (_, index) => 'E' + (index + 1));

// Gemini supports array bounds and enums. Check text limits, uniqueness and
// the relationship between fields locally before trusting any result.
function text(limit: number) {
  return z
    .string()
    .refine(
      (value) =>
        value.length <= limit &&
        value.trim().length > 0 &&
        !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value),
    );
}

function schema(refs: string[]) {
  const hypothesis = z.strictObject({
    hypothesis: text(200),
    rationale: text(800),
    refs: z.array(z.enum(refs)).min(1).max(6),
  });
  return z
    .strictObject({
      hypotheses: z.array(hypothesis).max(3),
      missingEvidence: z.array(text(240)).max(4),
    })
    .refine((value) => value.hypotheses.length > 0 || value.missingEvidence.length > 0);
}

const response = schema(aliases);

// Constrain generation to this report's aliases, then check every citation again locally.
export function responseSchema(refs: string[]) {
  const json = z.toJSONSchema(schema(refs));
  delete json.$schema;
  return json;
}

type GroundedHypothesis = {
  hypothesis: string;
  rationale: string;
  evidenceIds: string[];
  evidenceScore: number;
};

export function groundResponse(raw: unknown, context: Context) {
  const parsed = response.safeParse(raw);
  if (!parsed.success) return null;
  const observations = new Map(context.observations.map((item) => [item.ref, item.type]));
  const seen = new Set<string>();
  const hypotheses: GroundedHypothesis[] = [];

  // A citation embedded in prose must not bypass the structured reference list.
  const mentions = (text: string) => text.match(/\bE\d+\b/gi) ?? [];
  for (const gap of parsed.data.missingEvidence) {
    if (mentions(gap).some((ref) => !observations.has(ref))) return null;
  }
  for (const item of parsed.data.hypotheses) {
    const inline = mentions(item.hypothesis + ' ' + item.rationale);
    if (inline.some((ref) => !item.refs.includes(ref))) return null;
    const key = item.hypothesis.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);

    const evidenceIds: string[] = [];
    const types = new Set<string>();
    for (const ref of item.refs) {
      const type = observations.get(ref);
      const id = context.references[ref];
      if (!type || !id || evidenceIds.includes(id)) return null;
      evidenceIds.push(id);
      types.add(type);
    }

    // This score measures citation coverage. A rule contributes at most once,
    // and only when the hypothesis cites both observations of a matched pair.
    const hasPair = context.matches.some(
      ({ refs }) =>
        refs.length === 2 && refs[0] !== refs[1] && refs.every((ref) => item.refs.includes(ref)),
    );
    const evidenceScore =
      Math.min(2, evidenceIds.length) * 25 + (types.size > 1 ? 25 : 0) + (hasPair ? 25 : 0);
    hypotheses.push({
      hypothesis: item.hypothesis.trim(),
      rationale: item.rationale.trim(),
      evidenceIds,
      evidenceScore,
    });
  }
  return { hypotheses, missingEvidence: parsed.data.missingEvidence.map((value) => value.trim()) };
}
