export type Incident = {
  id: string;
  title: string;
  description: string | null;
  detectedAt: string;
  projectId: string;
  status: string;
  severity: string;
};
export type Evidence = {
  id: string;
  type: string;
  title: string;
  content: string;
  metadata: unknown;
  observedAt: string;
};
type Match = { rule: string; reason: string; evidenceIds: string[] };
type Run = {
  id: string;
  status: string;
  report: { matches: Match[]; evidenceIds: string[] } | null;
};
type Investigation = {
  id: string;
  status: string;
  correlationRunId: string;
  failureCode?: string;
  result: {
    hypotheses: {
      hypothesis: string;
      rationale: string;
      evidenceIds: string[];
      evidenceScore: number;
    }[];
    missingEvidence: string[];
  } | null;
};
export type Recommendation = {
  id: string;
  proposal: string;
  evidenceIds: string[];
  status: string;
  reason?: string;
};
export type Bundle = {
  incident: Incident;
  evidence: Evidence[];
  runs: Run[];
  investigations: Investigation[];
  recommendations: Recommendation[];
  audit: { id: string; action: string; createdAt: string }[];
};
export type Session = {
  role: 'guest' | 'local' | 'operator' | 'reviewer';
  investigations: boolean;
};

export function client(token = '') {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  async function send<T>(
    path: string,
    body?: unknown,
    method = body === undefined ? 'GET' : 'POST',
  ): Promise<T> {
    const h = new Headers(headers);
    if (body !== undefined) h.set('Content-Type', 'application/json');
    const response = await fetch('/api/v1/' + path, {
      method,
      headers: h,
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(40000),
    });
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw Error('API unavailable. Try again shortly.');
    const data = await response.json();
    if (!response.ok) throw Error(data.message || 'Request failed (' + response.status + ')');
    return data;
  }
  async function list<T>(path: string) {
    const all: T[] = [];
    for (let page = 1; page <= 100; page++) {
      const result = await send<{ items: T[]; total: number }>(path + '?limit=100&page=' + page);
      all.push(...result.items);
      if (all.length >= result.total || result.items.length < 100) return all;
    }
    throw Error('This list exceeds the workspace limit.');
  }
  async function bundle(id: string): Promise<Bundle> {
    const path = 'incidents/' + id;
    const [incident, evidence, runs, summaries, recommendations, audit] = await Promise.all([
      send<Incident>(path),
      list<Evidence>(path + '/evidence'),
      list<Run>(path + '/correlations'),
      list<Investigation>(path + '/investigations'),
      list<Recommendation>(path + '/recommendations'),
      list<Bundle['audit'][number]>(path + '/audit'),
    ]);
    const investigations = summaries.length
      ? [await send<Investigation>(path + '/investigations/' + summaries[0].id)]
      : [];
    evidence.sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
    return { incident, evidence, runs, investigations, recommendations, audit };
  }
  async function stream(
    id: string,
    signal: AbortSignal,
    refresh: () => void,
    status: (live: boolean) => void,
  ) {
    let delay = 1000;
    while (!signal.aborted) {
      try {
        const res = await fetch('/api/v1/incidents/' + id + '/stream', {
          headers,
          signal,
          cache: 'no-store',
          redirect: 'error',
        });
        if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/event-stream'))
          throw Error();
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = '';
        status(true);
        delay = 1000;
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          const frames = (pending + value).split(/\r?\n\r?\n/);
          pending = frames.pop()!;
          if (frames.some((f) => /^event:\s*snapshot\s*$/m.test(f))) refresh();
        }
      } catch {
        /* Reconnect after transient network errors. */
      }
      if (signal.aborted) return;
      status(false);
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 30000);
    }
  }
  return {
    bundle,
    stream,
    send,
    session: () => send<Session>('session'),
    incidents: () => list<Incident>('incidents'),
    projects: () => list<{ name: string; id: string }>('projects'),
    create: async (
      projectId: string,
      name: string,
      title: string,
      description: string,
      severity: string,
    ) => {
      const project = projectId || (await send<{ id: string }>('projects', { name })).id;
      return send<Incident>('incidents', { projectId: project, title, description, severity });
    },
  };
}
