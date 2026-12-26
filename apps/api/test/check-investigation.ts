import { randomUUID } from 'node:crypto';
import { validateEnv } from '../src/config/environment';
import { loadEnv } from '../src/config/load-env';
import { correlate } from '../src/modules/correlation/rules';
import { selectContext } from '../src/modules/investigations/context';
import { groundResponse } from '../src/modules/investigations/grounding';
import { InvestigationProvider, ProviderFailure } from '../src/modules/investigations/provider';
import { simulate } from '../src/modules/simulations/scenarios';

// This probe accepts no incident input and has no database or queue connection.
async function check(args: string[]) {
  if (args.length > 1 || (args.length === 1 && args[0] !== '--live')) {
    throw new Error('Unexpected arguments');
  }
  const detectedAt = new Date();
  const signals = simulate('POOL_EXHAUSTION', detectedAt).observations.map((item) => ({
    ...item,
    id: randomUUID(),
  }));
  const context = selectContext(signals, detectedAt, correlate(signals, detectedAt));
  const { observations, matches } = context;
  console.log(JSON.stringify({ observations, matches }, null, 2));
  if (!args.length) {
    console.log('Preview complete. No model request sent.');
    return;
  }
  loadEnv();
  const { GEMINI_MODEL, GEMINI_API_KEY } = validateEnv({ ...process.env, GEMINI_ENABLED: 'true' });
  if (!GEMINI_API_KEY) throw new Error('Missing key');
  const raw = await new InvestigationProvider().generate(GEMINI_API_KEY, GEMINI_MODEL, {
    observations,
    matches,
  });
  const result = groundResponse(raw, context);
  if (!result) throw new ProviderFailure('INVALID_RESPONSE');
  console.log('Validated response', {
    model: GEMINI_MODEL,
    hypotheses: result.hypotheses.length,
    evidenceScores: result.hypotheses.map((item) => item.evidenceScore),
    missingEvidence: result.missingEvidence.length,
  });
}

void check(process.argv.slice(2)).catch((error: unknown) => {
  const reason =
    error instanceof ProviderFailure
      ? error.code
      : 'Check local configuration, GEMINI_API_KEY and command arguments.';
  console.error('Investigation check failed.', reason);
  process.exitCode = 1;
});
