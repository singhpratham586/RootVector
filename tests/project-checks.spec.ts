import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Check project' }).click();
});

test('imports local reports and clears stale results on invalid input', async ({ page }) => {
  const dialog = page.getByRole('dialog', { name: 'Check project' });
  const status = dialog.getByTestId('check-status');
  const file = dialog.getByLabel('Test report');
  await file.setInputFiles({
    name: 'junit.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(
      '<testsuite tests="1" failures="1"><testcase name="checkout"><failure message="Missing tax rate"/></testcase></testsuite>',
    ),
  });
  await expect(status).toHaveText('Failed');
  await expect(dialog).toContainText('Missing tax rate');
  await expect(dialog.getByRole('button', { name: 'Draft incident' })).toHaveCount(0);
  await file.setInputFiles({
    name: 'skipped.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from('<testsuite><testcase name="disabled"><skipped/></testcase></testsuite>'),
  });
  await expect(status).toHaveText('Unknown');

  const passing = {
    numTotalTests: 1,
    numPassedTests: 1,
    numFailedTests: 0,
    success: true,
    testResults: [
      {
        name: 'api.test.ts',
        status: 'passed',
        assertionResults: [{ title: 'checkout', status: 'passed' }],
      },
    ],
  };
  await file.setInputFiles({
    name: 'jest.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(passing)),
  });
  await expect(status).toHaveText('Passed');
  await expect(dialog).not.toContainText('Missing tax rate');
  await file.setInputFiles({
    name: 'broken.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from('<testsuite>'),
  });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(status).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('an operator reviews a failure before saving a new incident', async ({ page }) => {
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Workspace access' }).click();
  await page.getByLabel('Bearer token').fill(process.env.TEST_OPERATOR!);
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await expect(page.getByRole('button', { name: 'New incident' })).toBeVisible();
  await page.getByRole('button', { name: 'Check project' }).click();
  await page.getByLabel('Test report').setInputFiles({
    name: 'orders.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(
      '<testsuite><testcase name="orders"><failure message="Expected 200"/></testcase></testsuite>',
    ),
  });
  await page.getByRole('button', { name: 'Draft incident' }).click();
  await expect(page.getByLabel('Description')).toHaveValue(/Expected 200/);
  await page.getByLabel('New project name').fill('CI import');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('heading', { name: /JUnit failure.*orders.xml/ })).toBeVisible();
});

test('checks the default GitHub branch and a selected GitLab pipeline', async ({ page }) => {
  const fixtures: Record<string, unknown> = {
    'api.github.com/repos/acme/orders': { default_branch: 'trunk' },
    'api.github.com/repos/acme/orders/actions/runs': {
      workflow_runs: [
        {
          id: 17,
          name: 'Verify',
          head_branch: 'trunk',
          head_sha: 'abc1234',
          status: 'completed',
          conclusion: 'success',
        },
      ],
    },
    'gitlab.com/api/v4/projects/acme/orders/pipelines/42': {
      id: 42,
      status: 'failed',
      ref: 'main',
      sha: 'abc1234',
    },
    'gitlab.com/api/v4/projects/acme/orders/pipelines/42/jobs': [
      { name: 'checkout-contract', status: 'failed' },
    ],
  };
  const requests: URL[] = [];
  await page.route(/^https:\/\//, (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const json = fixtures[url.host + decodeURIComponent(url.pathname)];
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      status: json ? 200 : 404,
      json: json ?? { message: 'Not found' },
    });
  });
  const dialog = page.getByRole('dialog', { name: 'Check project' });
  const check = async (link: string) => {
    await dialog.getByRole('textbox', { name: 'Project or CI link' }).fill(link);
    await dialog.getByRole('button', { name: 'Check link' }).click();
  };
  const status = dialog.getByTestId('check-status');
  await check('https://github.com/acme/orders');
  await expect(status).toHaveText('Passed');
  expect(requests.some((url) => url.searchParams.get('branch') === 'trunk')).toBe(true);
  await check('https://gitlab.com/acme/orders/-/pipelines/42');
  await expect(status).toHaveText('Failed');
  await expect(dialog).toContainText('checkout-contract');

  const count = requests.length;
  await check('https://github.com.example.org/acme/orders');
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(requests).toHaveLength(count);
  await check('https://github.com/acme/missing');
  await expect.poll(() => requests.length).toBeGreaterThan(count);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(status).toHaveCount(0);
});
