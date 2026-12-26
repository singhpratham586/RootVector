import { randomUUID } from 'node:crypto';
import { responseSchema } from '../src/modules/investigations/grounding';
import { InvestigationProvider } from '../src/modules/investigations/provider';

const model = 'gemini-3.1-flash-lite';
const key = randomUUID();
const input = {
  observations: [
    { ref: 'E1', type: 'LOG' as const, offsetSeconds: -90, facts: { code: 'HTTP_500' } },
    { ref: 'E2', type: 'LOG' as const, offsetSeconds: -60, facts: { code: 'HTTP_500' } },
  ],
  matches: [],
};
const answer = { hypotheses: [], missingEvidence: ['Request latency samples'] };
const candidate = {
  finishReason: 'STOP',
  content: { role: 'model', parts: [{ text: JSON.stringify(answer) }] },
};

describe('Investigation provider', () => {
  let transport: jest.SpiedFunction<typeof globalThis.fetch>;
  const generate = () => new InvestigationProvider().generate(key, model, input);

  beforeEach(() => {
    // Even an unexpected retry must stay offline.
    transport = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
  });

  afterEach(() => {
    try {
      expect(transport).toHaveBeenCalledTimes(1);
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('requests one bounded structured response without tools or credentials in the body', async () => {
    transport.mockResolvedValueOnce(Response.json({ candidates: [candidate] }));
    await expect(generate()).resolves.toEqual(answer);
    const [url, options] = transport.mock.calls[0]!;
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
    );
    expect(options).toMatchObject({
      method: 'POST',
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });
    const headers = new Headers(options?.headers);
    expect(headers.get('x-goog-api-key')).toBe(key);
    expect(headers.get('content-type')).toContain('application/json');
    const raw = String(options?.body);
    expect(raw).not.toContain(key);
    const body = JSON.parse(raw);
    expect(body.generationConfig).toMatchObject({
      maxOutputTokens: 2048,
      responseMimeType: 'application/json',
      responseJsonSchema: responseSchema(['E1', 'E2']),
    });
    expect(body).not.toHaveProperty('tools');
    expect(body).not.toHaveProperty('toolConfig');
  });

  it.each([
    [401, 'PROVIDER_DENIED'],
    [403, 'PROVIDER_DENIED'],
    [429, 'RATE_LIMITED'],
    [503, 'PROVIDER_UNAVAILABLE'],
  ] as const)('sanitizes upstream HTTP %i', async (status, code) => {
    const privateDetail = randomUUID();
    transport.mockResolvedValueOnce(new Response(privateDetail, { status }));
    await expect(generate()).rejects.toMatchObject({
      code,
      message: expect.not.stringContaining(privateDetail),
    });
  });

  it.each([
    ['TypeError', 'PROVIDER_UNAVAILABLE'],
    ['TimeoutError', 'TIMEOUT'],
  ])('sanitizes a transport %s', async (name, code) => {
    const privateDetail = randomUUID();
    transport.mockRejectedValueOnce(Object.assign(new Error(privateDetail), { name }));
    await expect(generate()).rejects.toMatchObject({
      code,
      message: expect.not.stringContaining(privateDetail),
    });
  });

  it.each([
    ['a blocked prompt', { promptFeedback: { blockReason: 'SAFETY' } }],
    ['no candidates', { candidates: [] }],
    ['a truncated response', { candidates: [{ ...candidate, finishReason: 'MAX_TOKENS' }] }],
    [
      'invalid candidate JSON',
      { candidates: [{ ...candidate, content: { parts: [{ text: '{' }] } }] },
    ],
    [
      'a function call next to valid text',
      {
        candidates: [
          {
            ...candidate,
            content: {
              parts: [...candidate.content.parts, { functionCall: { name: 'approve', args: {} } }],
            },
          },
        ],
      },
    ],
  ])('rejects %s', async (_description, envelope) => {
    transport.mockResolvedValueOnce(Response.json(envelope));
    await expect(generate()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('rejects malformed upstream JSON', async () => {
    transport.mockResolvedValueOnce(new Response('{'));
    await expect(generate()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('limits decoded bytes even when the response omits Content-Length', async () => {
    // The envelope is valid and under 64 Ki characters but over 64 KiB in UTF-8.
    const response = Response.json({ candidates: [candidate], padding: 'é'.repeat(33_000) });
    expect(response.headers.has('content-length')).toBe(false);
    transport.mockResolvedValueOnce(response);
    await expect(generate()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
