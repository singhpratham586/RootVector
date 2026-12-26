import { test, expect } from '@playwright/test';

test('explore simulated incidents and inspect citations', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Checkout errors after a release' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next incident' })).toBeVisible();
  await expect(page.locator('.artwork img')).toHaveJSProperty('complete', true);
  expect(
    await page.locator('.artwork img').evaluate((image: HTMLImageElement) => image.naturalWidth),
  ).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Next incident' }).hover();
  await expect(page.locator('.vector-reticle')).toHaveClass(/engaged/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('body')).not.toHaveClass(/vector-pointer/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'Previous incident' }).click();
  await expect(page.locator('h1')).toContainText('Order API');
  await page.getByRole('button', { name: 'Next incident' }).click();
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(page.locator('.reading')).toContainText('Checkout baseline');
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Open incidents' }).click();
  await page.getByPlaceholder('Search incidents').fill('pool');
  await expect(page.locator('.case')).toHaveCount(0);
  await page.getByPlaceholder('Search incidents').fill('database');
  await page.locator('.case').click();
  await page.locator('.node').nth(1).click();
  await expect(page.locator('.detail')).toContainText('40 to 10');
  await page.setViewportSize({ width: 390, height: 840 });
  expect(await page.locator('body').evaluate((e) => e.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Open incidents' }).click();
  await page.getByPlaceholder('Search incidents').fill('');
  await page.getByText('Order API pipeline failed').click();
  await expect(page.locator('.dial')).toContainText('75');
  await page.getByLabel('How the evidence score works').click();
  await expect(page.locator('.method p')).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByLabel('Export report').click();
  expect((await pending).suggestedFilename()).toBe('rootvector-INC-1040.json');
});

test('operator requests correlation, reviewer records a decision over a live session', async ({
  browser,
  request,
}) => {
  const origin = process.env.TEST_BASE!;
  const op = process.env.TEST_OPERATOR!,
    reviewer = process.env.TEST_REVIEWER!;
  const headers = { Authorization: 'Bearer ' + op };
  const base = origin + '/api/v1';
  expect((await request.get(base + '/incidents')).status()).toBe(401);
  const project = await (
    await request.post(base + '/projects', { headers, data: { name: 'Browser verification' } })
  ).json();
  const incident = await (
    await request.post(base + '/incidents', {
      headers,
      data: { projectId: project.id, title: 'Checkout test ' + project.id, severity: 'SEV2' },
    })
  ).json();
  const url = base + '/incidents/' + incident.id;
  const evidence = await request.post(url + '/evidence', {
    headers,
    data: {
      type: 'LOG',
      title: 'Timeout observed',
      source: 'test',
      content: 'Checkout timed out.',
    },
  });
  expect(evidence.ok()).toBe(true);
  async function open(token: string) {
    const page = await browser.newPage();
    await page.goto(origin);
    await page.getByText('Workspace access').click();
    await page.getByLabel('Bearer token').fill(token);
    await page.getByText('Open workspace').click();
    await page.getByRole('heading', { name: incident.title }).waitFor();
    await expect(page.locator('.mode')).toHaveText('Live');
    return page;
  }
  const author = await open(op);
  const reader = await open(reviewer);
  await reader.getByRole('button', { name: /Reviews/ }).click();
  await author.getByText('Run correlation').click();
  await author.getByRole('button', { name: /Reviews/ }).click();
  await author.getByRole('button', { name: 'Propose', exact: true }).click({ timeout: 40000 });
  await author
    .getByLabel('Proposal', { exact: true })
    .fill('Compare request duration against the previous hour.');
  await author.getByLabel('Timeout observed').check();
  await author.getByText('Confirm', { exact: true }).click();
  await reader.getByText('Approve', { exact: true }).click();
  await reader.getByLabel('Reason').fill('Suitable for manual inspection.');
  await reader.getByText('Confirm', { exact: true }).click();
  await expect(author.getByRole('heading', { name: 'Approved' })).toBeVisible({ timeout: 15000 });
  await author.close();
  await reader.close();
});
