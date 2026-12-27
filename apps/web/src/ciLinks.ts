import type { CheckResult } from './checkResult';

type Run = {
  id: number;
  status: string;
  name?: string;
  conclusion?: string;
  head_branch?: string;
  head_sha?: string;
  ref?: string;
  sha?: string;
};
type Job = Pick<Run, 'name' | 'status' | 'conclusion'> & { allow_failure?: boolean };

function parseLink(input: string) {
  const invalid = new Error(
    'Enter a public GitHub or GitLab.com project, workflow, run or pipeline link.',
  );
  const raw = input.trim().replace(/^(?=(?:github|gitlab)\.com\/)/i, 'https://');
  if (!/^https:\/\/(github|gitlab)\.com\//i.test(raw) || raw.length > 2048) throw invalid;
  // Only path identifiers are used in API calls. Never forward a query, fragment or credentials.
  const path = raw.split(/[?#]/)[0].split('/').slice(3).join('/').replace(/\/$/, '');
  const github = new URL(raw).hostname === 'github.com';
  const match = github
    ? /^([^/]+\/[^/]+)(?:\/actions(?:\/runs\/(\d+)(?:\/job\/\d+)?|\/workflows\/([\w.-]+\.ya?ml))?)?$/.exec(
        path,
      )
    : /^(.+?)(?:\/-\/pipelines(?:\/(\d+))?)?$/.exec(path);
  if (!match) throw invalid;
  const project = match[1].replace(/\.git$/, '');
  const parts = project.split('/');
  if (
    parts.length < 2 ||
    parts.some((part) => !/^[\w.-]+$/.test(part) || /^\.+$/.test(part) || part === '-') ||
    (match[2] && !/^[1-9]\d*$/.test(match[2]))
  )
    throw invalid;
  const api = github
    ? 'https://api.github.com/repos/' + project
    : 'https://gitlab.com/api/v4/projects/' + encodeURIComponent(project);
  return { github, project, api, id: match[2], workflow: match[3] };
}

async function read<T>(url: string, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(
      'Could not reach the public CI API. Check your connection or import a test report.',
      { cause: error },
    );
  }
  if (
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
  ) {
    throw new Error('The public CI API rate limit was reached. Try later or import a test report.');
  }
  if ([401, 403, 404].includes(response.status)) {
    throw new Error(
      'Project or CI run unavailable. Check the link and ensure CI results are public.',
    );
  }
  if (!response.ok)
    throw new Error('The CI API returned HTTP ' + response.status + '. Try again later.');
  return response.json();
}

function outcome(state: string): CheckResult['status'] {
  if (state === 'success') return 'passed';
  if (['failed', 'failure', 'timed_out', 'startup_failure'].includes(state)) return 'failed';
  if (
    [
      'queued',
      'in_progress',
      'pending',
      'waiting',
      'requested',
      'running',
      'created',
      'waiting_for_resource',
      'waiting_for_callback',
      'preparing',
      'scheduled',
    ].includes(state)
  )
    return 'pending';
  return 'unknown';
}

export async function checkLink(input: string, signal: AbortSignal): Promise<CheckResult> {
  const { github, project, api, id, workflow } = parseLink(input);
  const source = github ? 'GitHub Actions' : 'GitLab CI';
  const web = (github ? 'https://github.com/' : 'https://gitlab.com/') + project;
  const runs = github ? '/actions/runs' : '/pipelines';
  const page = github ? '/actions' : '/-/pipelines';
  let run: Run;
  if (id) {
    run = await read<Run>(api + runs + '/' + id, signal);
  } else {
    const { default_branch: branch } = await read<{ default_branch?: string }>(api, signal);
    if (!branch)
      throw new Error('No default branch available. Paste a direct run or pipeline link.');
    const list = workflow ? '/actions/workflows/' + workflow + '/runs' : runs;
    const url =
      api + list + (github ? '?branch=' : '?ref=') + encodeURIComponent(branch) + '&per_page=1';
    const items = github
      ? (await read<{ workflow_runs: Run[] }>(url, signal)).workflow_runs
      : await read<Run[]>(url, signal);
    if (!Array.isArray(items)) throw new Error('The CI API returned an invalid run list.');
    if (items.length === 0) {
      return {
        source,
        title: project,
        status: 'unknown',
        failures: [],
        url: web + page,
        summary:
          'No public ' + (github ? 'workflow runs' : 'pipelines') + ' found on ' + branch + '.',
      };
    }
    run = items[0];
  }
  if (
    !Number.isSafeInteger(run?.id) ||
    run.id <= 0 ||
    typeof run.status !== 'string' ||
    (id && String(run.id) !== id)
  ) {
    throw new Error('The CI API returned an invalid run.');
  }
  const state = github && run.status === 'completed' ? run.conclusion || 'unknown' : run.status;
  const status = outcome(state);
  const label = github ? (run.name || 'Workflow') + ' run' : 'Pipeline';
  const scope = (id ? '' : 'Latest ') + label + ' #' + run.id;
  const ref = github ? run.head_branch : run.ref;
  const sha = github ? run.head_sha : run.sha;
  const result: CheckResult = {
    source,
    title: project,
    status,
    summary: scope + ' · ' + state.replaceAll('_', ' '),
    url: web + (github ? runs : page) + '/' + run.id,
    detail: [ref, sha?.slice(0, 8)].filter(Boolean).join(' · '),
    failures: [],
  };
  if (status === 'failed') {
    // Some public pipelines do not expose their jobs. Preserve the known result.
    const url = api + runs + '/' + run.id + '/jobs?per_page=100';
    try {
      const jobs = github
        ? (await read<{ jobs: Job[] }>(url, signal)).jobs
        : await read<Job[]>(url, signal);
      for (const job of jobs) {
        if (
          !job.allow_failure &&
          job.name &&
          outcome((github ? job.conclusion : job.status) || '') === 'failed'
        ) {
          result.failures.push(job.name);
        }
      }
      if (jobs.length === 100) result.detail += ' · First 100 jobs only';
    } catch (error) {
      if (signal.aborted) throw error;
      result.detail += ' · Job details unavailable';
    }
  }
  return result;
}
