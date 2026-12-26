import { randomUUID } from 'node:crypto';
import { groundResponse, responseSchema } from '../src/modules/investigations/grounding';

const ids = { E1: randomUUID(), E2: randomUUID(), E3: randomUUID(), E4: randomUUID() };
const context: Parameters<typeof groundResponse>[1] = {
  observations: [
    { ref: 'E1', type: 'METRIC', offsetSeconds: -90, facts: { value: 99 } },
    { ref: 'E2', type: 'LOG', offsetSeconds: -60, facts: { code: 'DB_POOL_TIMEOUT' } },
    { ref: 'E3', type: 'METRIC', offsetSeconds: -40, facts: { value: 100 } },
    { ref: 'E4', type: 'PIPELINE', offsetSeconds: -30, facts: { status: 'failed' } },
  ],
  matches: [{ rule: 'POOL_TIMEOUT', refs: ['E1', 'E2'] }],
  references: ids,
  omitted: 0,
};
const claim = {
  hypothesis: 'The pool may have been exhausted',
  rationale: 'High utilization preceded the connection timeout.',
  refs: ['E1', 'E2'],
};
const valid = { hypotheses: [claim], missingEvidence: [] };

it('describes a closed schema without disclosing evidence UUIDs', () => {
  const outputSchema = responseSchema(['E1', 'E2', 'E3', 'E4']);
  expect(outputSchema).toMatchObject({
    additionalProperties: false,
    properties: {
      hypotheses: {
        maxItems: 3,
        items: {
          additionalProperties: false,
          properties: {
            refs: { minItems: 1, maxItems: 6, items: { enum: ['E1', 'E2', 'E3', 'E4'] } },
          },
        },
      },
      missingEvidence: { maxItems: 4 },
    },
  });
  expect(JSON.stringify(outputSchema)).not.toContain(ids.E1);
});

it('maps citations per hypothesis in answer order and awards each scoring component once', () => {
  const raw = {
    hypotheses: [
      claim,
      { ...claim, hypothesis: 'A slow query could be holding connections', refs: ['E3', 'E1'] },
      { ...claim, hypothesis: 'Traffic may have increased', refs: ['E2'] },
    ],
    missingEvidence: ['Query durations'],
  };
  const result = groundResponse(raw, context);
  expect(result?.hypotheses).toMatchObject([
    { evidenceIds: [ids.E1, ids.E2], evidenceScore: 100 },
    { evidenceIds: [ids.E3, ids.E1], evidenceScore: 50 },
    { evidenceIds: [ids.E2], evidenceScore: 25 },
  ]);
  expect(result?.hypotheses[0]).not.toHaveProperty('refs');
  expect(result?.missingEvidence).toEqual(raw.missingEvidence);
});

it('requires both matched references for the rule bonus and caps the score at 100', () => {
  const score = (refs: string[]) =>
    groundResponse({ ...valid, hypotheses: [{ ...claim, refs }] }, context)?.hypotheses[0]
      ?.evidenceScore;
  expect(score(['E2', 'E3', 'E4'])).toBe(75);
  expect(score(['E3', 'E2', 'E1', 'E4'])).toBe(100);
  const sameType = { ...context, matches: [{ rule: 'PIPELINE_JOB_FAILURE', refs: ['E1', 'E3'] }] };
  const result = groundResponse(
    { ...valid, hypotheses: [{ ...claim, refs: ['E1', 'E3'] }] },
    sameType,
  );
  expect(result?.hypotheses[0]?.evidenceScore).toBe(75);
});

it('rejects invented, malformed, repeated and unselected evidence across the entire response', () => {
  for (const refs of [
    [],
    ['E1', 'E1'],
    ['E12'],
    ['E01'],
    ['E13'],
    [ids.E1],
    ['e2'],
    ['E1', 'E9'],
  ]) {
    const other = { ...claim, hypothesis: 'Traffic surge', refs };
    expect(groundResponse({ ...valid, hypotheses: [claim, other] }, context)).toBeNull();
  }
  const unsent = { ...context, observations: context.observations.slice(0, 1) };
  expect(groundResponse(valid, unsent)).toBeNull();
  const duplicate = { ...context, references: { ...ids, E2: ids.E1 } };
  expect(groundResponse(valid, duplicate)).toBeNull();
});

it('rejects invented citations in prose even when structured references are valid', () => {
  const withText = (rationale: string) => ({ ...valid, hypotheses: [{ ...claim, rationale }] });
  expect(groundResponse(withText('Utilization E1 preceded timeout E2.'), context)).not.toBeNull();
  expect(groundResponse(withText('The latency in E11 rose sharply.'), context)).toBeNull();
  expect(groundResponse(withText('The deployment in E4 was recent.'), context)).toBeNull();
  expect(groundResponse({ ...valid, missingEvidence: ['Details of E9'] }, context)).toBeNull();
});

it('rejects injected fields at both levels, including model-assigned scores and approvals', () => {
  for (const extra of [
    { evidenceScore: 100 },
    { approved: true },
    { action: 'deploy' },
    { tools: [] },
  ]) {
    expect(groundResponse({ ...valid, ...extra }, context)).toBeNull();
    expect(groundResponse({ ...valid, hypotheses: [{ ...claim, ...extra }] }, context)).toBeNull();
  }
});

it('requires an explicit gap for abstention and enforces text and collection limits', () => {
  const abstention = { hypotheses: [], missingEvidence: ['Connection counts'] };
  expect(groundResponse(abstention, context)).toEqual(abstention);
  const duplicate = { ...claim, hypothesis: '  THE   POOL may have been exhausted ' };
  const tooMany = [1, 2, 3, 4].map((i) => ({ ...claim, hypothesis: 'Cause ' + i }));
  for (const raw of [
    null,
    { hypotheses: [] },
    { hypotheses: [], missingEvidence: [] },
    { ...valid, missingEvidence: ['   '] },
    { ...valid, missingEvidence: ['a', 'b', 'c', 'd', 'e'] },
    { ...valid, missingEvidence: ['x'.repeat(241)] },
    { ...valid, hypotheses: [claim, duplicate] },
    { ...valid, hypotheses: tooMany },
    { ...valid, hypotheses: [{ ...claim, rationale: 'a\nb' }] },
    { ...valid, hypotheses: [{ ...claim, rationale: 'a\u0000b' }] },
    { ...valid, hypotheses: [{ ...claim, rationale: 'x'.repeat(801) }] },
    { ...valid, hypotheses: [{ ...claim, hypothesis: 'x'.repeat(201) }] },
  ]) {
    expect(groundResponse(raw, context)).toBeNull();
  }
});
