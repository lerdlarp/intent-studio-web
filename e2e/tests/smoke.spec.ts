import { expect, test } from '@playwright/test';
import { OFFICE_PROMPT, openTable, proposeAndKeep } from './zone';

// Smoke: open the Office demo room, describe it in the bar, keep the proposal; the verdict counts zones on target and
// every zone in the room table shows an estimate.
// SCREENSHOT=<path> also saves a 1440×900 @2x screenshot after keeping the proposal.
if (process.env.SCREENSHOT) test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

test('open the Office demo room, keep a proposal, estimates are shown', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /204 Open office/ }).click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('verdict')).toContainText('no lighting yet');

  await proposeAndKeep(page, OFFICE_PROMPT);
  const verdict = page.getByTestId('verdict');
  await expect(verdict).toContainText('estimate');
  await expect(verdict).toContainText('W/ft²');
  const zones = Number(/of (\d+) zones?/.exec((await verdict.textContent()) ?? '')?.[1]);
  expect(zones).toBeGreaterThan(1);
  // no API key in e2e: the rules fallback is reported
  await expect(page.getByTestId('ai-issue')).toContainText('The agent is offline — using rules');

  const table = await openTable(page);
  const rows = table.getByTestId('table-row');
  expect(await rows.count()).toBeGreaterThanOrEqual(zones);
  for (const row of await rows.all()) await expect(row).toContainText(/\d/);
  await expect(table).toContainText('Every value is an estimate');

  // unit toggle (if the header still offers one) changes display only
  const metric = page.getByText('m · lx');
  if (await metric.count()) {
    await metric.click();
    await expect(table).toContainText(/lx/);
    await page.getByText('ft · fc').click();
  }

  if (process.env.SCREENSHOT) {
    await page.getByTestId('table-toggle').click();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: process.env.SCREENSHOT, fullPage: false });
  }
});
