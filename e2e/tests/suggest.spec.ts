import { expect, test } from '@playwright/test';
import { OFFICE_PROMPT, accepted, design, openRoom, project, propose, saved, suggested } from './zone';

// Phase 4 in v2: a proposal with no API key takes the rules fallback and says so (the offline notice, dismissable,
// back on the next AI call); its zones land as open suggestions; Keep accepts them; accepted zones carry a suggested
// CCT; a second proposal never re-suggests a kept zone.
test('a proposal offline uses the rules: offline notice, kept zones carry a suggested CCT', async ({
  page,
  request,
}) => {
  const { roomId } = await project(request, 'Suggest offline');
  await openRoom(page, 'Suggest offline', /204 Open office/);

  await propose(page, OFFICE_PROMPT);
  await expect.poll(async () => suggested(await design(request, roomId)).length).toBeGreaterThan(0);
  await expect(page.getByTestId('ai-issue')).toContainText('The agent is offline — using rules');
  await expect(page.getByTestId('ai-issue')).toHaveAttribute('data-kind', 'offline');

  await page.getByTestId('proposal-keep').click();
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  await expect(page.getByTestId('solving')).toHaveCount(0);
  await saved(page);
  const kept = accepted(await design(request, roomId));
  expect(kept.length).toBeGreaterThan(0);
  // the kept zones carry a suggested CCT the designer can still override
  await expect
    .poll(async () => accepted(await design(request, roomId)).some((i) => i.behavior.cct && i.cctSuggested))
    .toBe(true);

  // the advice that lands after keeping can raise the notice again, so dismiss until it stays gone
  await expect(async () => {
    const notice = page.getByRole('button', { name: 'Dismiss agent notice' });
    if (await notice.isVisible()) await notice.click();
    await expect(page.getByTestId('ai-issue')).toHaveCount(0, { timeout: 1000 });
  }).toPass();

  // a second proposal: the notice is back; kept zones are not suggested again (it may suggest nothing new at all)
  const input = page.getByTestId('prompt-input');
  await input.click();
  await input.fill(`${OFFICE_PROMPT} Make it warmer.`);
  await page.getByTestId('propose-button').click();
  await expect(page.getByTestId('ai-issue')).toContainText('The agent is offline — using rules', { timeout: 20_000 });
  await expect(page.getByTestId('solving')).toHaveCount(0);
  await saved(page);
  const d = await design(request, roomId);
  const keptLabels = new Set(kept.map((i) => i.label));
  expect(suggested(d).filter((i) => keptLabels.has(i.label))).toEqual([]);
  expect(accepted(d).map((i) => i.id)).toEqual(expect.arrayContaining(kept.map((i) => i.id)));
  if (await page.getByTestId('proposal-discard').isVisible()) {
    await page.getByTestId('proposal-discard').click();
    await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  }
});
