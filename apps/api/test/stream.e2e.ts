import { randomUUID } from 'node:crypto';
import { setup } from './support';
import { CorrelationService } from '../src/modules/correlation/correlation.service';

it('protects the event stream and reports an audited change without returning incident content', async () => {
  const token = randomUUID();
  const ctx = await setup(undefined, { OPERATOR_TOKEN: token, REVIEWER_TOKEN: randomUUID() });
  const stop = new AbortController();
  try {
    const project = await ctx.db.project.create({ data: { name: 'Stream test' } });
    const { incidentId } = await ctx.app
      .get(CorrelationService)
      .simulate(project.id, 'CI_FAILURE', randomUUID());
    await ctx.app.listen(0, '127.0.0.1');
    const url = (await ctx.app.getUrl()) + '/api/v1/incidents/' + incidentId;
    const headers = { Authorization: 'Bearer ' + token };
    expect((await fetch(url + '/stream')).status).toBe(401);
    const response = await fetch(url + '/stream', {
      headers,
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(13000)]),
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    async function revision() {
      while (!buffer.includes('\n\n')) {
        const next = await reader.read();
        if (next.done) throw Error('Stream closed');
        buffer += decoder.decode(next.value, { stream: true }).replace(/\r/g, '');
      }
      const end = buffer.indexOf('\n\n');
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      expect(event).toContain('event: snapshot');
      return JSON.parse(event.split('data: ')[1]!);
    }
    const first = await revision();
    const change = await fetch(url + '/status', {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'INVESTIGATING' }),
    });
    expect(change.status).toEqual(200);
    expect(await revision()).toEqual({ revision: first.revision + 1 });
    await reader.cancel();
  } finally {
    stop.abort();
    await ctx.close();
  }
}, 25000);
