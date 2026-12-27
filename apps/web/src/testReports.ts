import type { CheckResult } from './checkResult';

const maxFailures = 8;

class Results {
  passed = 0;
  failed = 0;
  skipped = 0;
  incomplete = false;
  runFailed = false;
  failures: string[] = [];

  failure(name: string, message: string) {
    this.runFailed = true;
    if (this.failures.length >= maxFailures) return;
    const text = [name, message].filter(Boolean).join(' — ').replace(/\s+/g, ' ').trim();
    this.failures.push(text.length > 400 ? text.slice(0, 399) + '…' : text);
  }

  result(title: string, source: CheckResult['source']): CheckResult {
    const status = this.runFailed
      ? 'failed'
      : this.incomplete || !this.passed
        ? 'unknown'
        : 'passed';
    return {
      source,
      title,
      status,
      summary: `${this.passed} passed · ${this.failed} failed · ${this.skipped} skipped`,
      failures: this.failures,
      detail:
        status === 'unknown'
          ? 'The report is incomplete or contains no executed tests.'
          : this.failed > maxFailures
            ? `Showing the first ${maxFailures} failures.`
            : undefined,
    };
  }
}

function junit(text: string) {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) {
    throw Error('Export JUnit XML without a DTD, entities or stylesheets.');
  }
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  const root = xml.documentElement;
  if (xml.querySelector('parsererror') || !['testsuites', 'testsuite'].includes(root.localName)) {
    throw Error('Expected valid JUnit XML with a testsuite or testsuites root.');
  }
  const run = new Results();
  for (const test of xml.getElementsByTagNameNS('*', 'testcase')) {
    const name = test.getAttribute('name');
    const status = (test.getAttribute('status') || 'run').toLowerCase();
    const children = Array.from(test.children);
    const error = children.find((el) => ['failure', 'error'].includes(el.localName));
    if (error || ['failed', 'failure', 'error'].includes(status)) {
      run.failed++;
      run.failure(
        name || 'Test failure',
        error?.getAttribute('message') || error?.textContent || status,
      );
    } else if (
      children.some((el) => el.localName === 'skipped') ||
      ['skipped', 'disabled', 'notrun', 'ignored', 'pending'].includes(status)
    ) {
      run.skipped++;
    } else if (name && ['run', 'passed', 'success', 'completed'].includes(status)) {
      run.passed++;
    } else run.incomplete = true;
  }
  // A suite can fail during setup without ever producing a failed testcase.
  for (const suite of xml.querySelectorAll('testsuites, testsuite')) {
    const count = (key: string) => {
      const value = suite.getAttribute(key) ?? '0';
      if (!/^\d+$/.test(value)) throw Error('Invalid JUnit test counts.');
      return Number(value);
    };
    const error = Array.from(suite.children).find((el) =>
      ['error', 'failure'].includes(el.localName),
    );
    if (error || (!run.failed && count('failures') + count('errors') > 0)) {
      run.failure(
        suite.getAttribute('name') || 'Suite failure',
        error?.getAttribute('message') || error?.textContent || 'JUnit reported a failure.',
      );
    }
    if (
      count('tests') > run.passed + run.failed + run.skipped ||
      count('skipped') + count('disabled') > run.skipped
    )
      run.incomplete = true;
  }
  return run;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function jest(text: string) {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error('Invalid JSON. Select a Jest or Vitest JSON report.');
  }
  if (!object(data) || !Array.isArray(data.testResults) || typeof data.success !== 'boolean') {
    throw Error('Expected a Jest or Vitest JSON report with success and testResults.');
  }
  const run = new Results();
  for (const suite of data.testResults) {
    if (!object(suite) || !Array.isArray(suite.assertionResults))
      throw Error('Invalid test suite in JSON report.');
    const before = run.failed;
    for (const test of suite.assertionResults) {
      if (!object(test)) throw Error('Invalid assertion in JSON report.');
      if (test.status === 'failed') {
        run.failed++;
        const name = typeof test.fullName === 'string' ? test.fullName : test.title;
        const message = Array.isArray(test.failureMessages) ? test.failureMessages[0] : '';
        run.failure(
          typeof name === 'string' ? name : 'Failed test',
          typeof message === 'string' ? message : '',
        );
      } else if (test.status === 'passed') run.passed++;
      else if (['pending', 'skipped', 'disabled', 'todo'].includes(String(test.status)))
        run.skipped++;
      else run.incomplete = true;
    }
    if (suite.status === 'failed' && before === run.failed) {
      run.failure(
        typeof suite.name === 'string' ? suite.name : 'Suite failure',
        typeof suite.message === 'string' ? suite.message : '',
      );
    }
  }
  if (data.wasInterrupted === true) run.incomplete = true;
  const count = (key: string, fallback = 0) => {
    const n = data[key] ?? fallback;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0)
      throw Error('Invalid JSON test counts.');
    return n;
  };
  const total = run.passed + run.skipped + run.failed;
  if (count('numTotalTests', total) !== total || count('numPassedTests', run.passed) !== run.passed)
    run.incomplete = true;
  if (
    !run.runFailed &&
    ((!data.success && !run.incomplete) || count('numFailedTests') || count('numFailedTestSuites'))
  ) {
    run.failure('Test run failed', 'The report contains no further failure details.');
  }
  return run;
}

export async function checkReport(file: File): Promise<CheckResult> {
  if (!/\.(xml|json)$/i.test(file.name))
    throw Error('Choose a JUnit .xml or Jest/Vitest .json report.');
  if (file.size > 5 * 1024 * 1024) throw Error('Choose a report of 5 MiB or less.');
  const text = (await file.text()).trim();
  if (!text) throw Error('This report is empty.');
  return /\.xml$/i.test(file.name)
    ? junit(text).result(file.name, 'JUnit')
    : jest(text).result(file.name, 'Jest/Vitest');
}
