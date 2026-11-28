import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createFixture, createIntent, createRoom } from '../../packages/core/src/index';
import {
  OFFICE_PROMPT,
  clickZone,
  design,
  openRoom,
  openTable,
  project,
  proposeAndKeep,
  saved,
  smallestZone,
  targetOf,
  type Design,
} from './zone';

// The v2 zone card (replaces the step panel's zone sentence, More settings and the inspector): a click on a zone opens
// one small card with the name and kind, a target stepper in fc, the estimate, the luminaire line and — when the zone
// misses — "Short by X fc" with one fix. Delete / Backspace removes the zone with an Undo toast. A target the designer
// set survives a later proposal.
test.use({ viewport: { width: 1440, height: 900 } });

const half = (x: number) => [
  { x, y: 0 },
  { x: x + 10, y: 0 },
  { x: x + 10, y: 16 },
  { x, y: 16 },
];

/** A 20 × 16 ft room with two hand-tuned ambient zones side by side: one with no target, one asking for far more
 * light than its single fixture gives. */
async function open(request: APIRequestContext, page: Page, name: string) {
  const project0 = await (await request.post('/api/projects', { data: { name } })).json();
  const floor = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 16 },
    { x: 0, y: 16 },
  ];
  const room = createRoom({ label: 'Review room', floor: [floor] });
  const added = await (
    await request.post(`/api/projects/${project0.id}/rooms`, { data: { room, sourceAssetId: null } })
  ).json();
  const intents = ['No target zone', 'High minimum zone'].map((label, index) =>
    createIntent({
      id: `panel-${index}`,
      label,
      kind: 'Ambient',
      region: half(index * 10),
      handTuned: true,
      target: index ? { minimum: 80, average: 90, maximum: 150 } : { minimum: null, average: null, maximum: null },
      fixtures: [
        createFixture({ intentId: `panel-${index}`, center: { x: index * 10 + 2, y: 2 }, height: 9, mount: 'ceiling' }),
      ],
    }),
  );
  expect(
    (await request.put(`/api/rooms/${added.id}/design`, { data: { revision: 0, intents, removedExisting: [] } })).ok(),
  ).toBe(true);
  await openRoom(page, name, /^Review room/);
  await expect(page.getByTestId('verdict')).toContainText(/of \d+ zones? on target/);
  const read = async (): Promise<Design> => (await request.get(`/api/rooms/${added.id}/design`)).json();
  return { read, d: await read() };
}

test('the card holds name, kind, target, estimate, luminaire and one fix — nothing else', async ({ page, request }) => {
  const { d } = await open(request, page, 'Card content');
  const card = await clickZone(page, d, 'panel-1');
  await expect(card).toContainText('High minimum zone');
  await expect(card).toContainText('Ambient');
  await expect.poll(() => targetOf(page)).toBe(90);
  await expect(card.getByTestId('zone-estimate')).toContainText('fc');
  await expect(card).toContainText(/estimate/i);
  await expect(card).toContainText(/1 × /); // one fixture: "1 × <luminaire>"
  // it misses by a lot: Short by X fc and one primary fix
  await expect(card).toContainText(/Short by [\d.]+ fc/);
  await expect(card.getByTestId('zone-fix')).toHaveCount(1);
  await expect(card.getByTestId('zone-fix')).toBeVisible();
  // gone: slider, estimate bar, More settings, snap, trash
  await expect(card.getByRole('slider')).toHaveCount(0);
  for (const id of ['target-slider', 'more-settings', 'snap-grid', 'delete-zone', 'merge-zones'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  const box = (await card.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await page.screenshot({ path: fileURLToPath(new URL('../../docs/screenshots/panel-selected.png', import.meta.url)) });

  // the other zone has no target: no miss, no fix
  const other = await clickZone(page, d, 'panel-0');
  await expect(other).toContainText('No target zone');
  await expect(other.getByTestId('zone-fix')).toHaveCount(0);
  await expect(other).not.toContainText('Short by');
});

test('the target stepper and a typed target save, and survive switching zones', async ({ page, request }) => {
  const { read, d } = await open(request, page, 'Card target');
  const target = async (id: string) => {
    const i = (await read()).intents.find((x) => x.id === id)!;
    return [i.target.average, i.targetEdited];
  };

  // − then + on the high zone (its minimum stays below the average)
  let card = await clickZone(page, d, 'panel-1');
  await card.getByTestId('zone-target-minus').click();
  await expect.poll(() => targetOf(page)).toBeLessThan(90);
  const lower = await targetOf(page);
  expect(lower).toBeGreaterThanOrEqual(80);
  await expect.poll(() => target('panel-1')).toEqual([lower, true]);
  await card.getByTestId('zone-target-plus').click();
  await expect.poll(() => targetOf(page)).toBe(90);
  await expect.poll(() => target('panel-1')).toEqual([90, true]);

  // a typed target on the zone with none
  card = await clickZone(page, d, 'panel-0');
  const input = card.getByTestId('zone-target-input');
  await input.fill('30');
  await input.press('Enter');
  await expect.poll(() => target('panel-0')).toEqual([30, true]);
  await expect(page.getByTestId('solving')).toHaveCount(0);

  await clickZone(page, d, 'panel-1');
  await expect.poll(() => targetOf(page)).toBe(90);
  await clickZone(page, d, 'panel-0');
  await expect.poll(() => targetOf(page)).toBe(30);
  await saved(page);
});

test('Delete and Backspace remove the selected zone; Undo brings it back', async ({ page, request }) => {
  const { read, d } = await open(request, page, 'Card delete');
  const zones = async () => (await read()).intents.map((i) => i.id).sort();
  const canvas = page.getByTestId('plan-canvas');

  // Delete on the plan, then the toast's Undo
  await clickZone(page, d, 'panel-0');
  await canvas.focus();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('zone-card')).toHaveCount(0);
  await expect.poll(zones).toEqual(['panel-1']);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Deleted “No target zone”');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toHaveCount(0);
  await expect.poll(zones).toEqual(['panel-0', 'panel-1']);

  // Backspace, then the header's Undo
  await clickZone(page, await read(), 'panel-1');
  await canvas.focus();
  await page.keyboard.press('Backspace');
  await expect.poll(zones).toEqual(['panel-0']);
  await expect(page.getByTestId('toast')).toContainText('Deleted “High minimum zone”');
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(zones).toEqual(['panel-0', 'panel-1']);
  await saved(page);
});

test('a target the designer set survives a later proposal', async ({ page, request }) => {
  const { roomId } = await project(request, 'Card kept target');
  await openRoom(page, 'Card kept target', /204 Open office/);
  await proposeAndKeep(page, OFFICE_PROMPT);
  const d = await design(request, roomId);
  const zone = smallestZone(d);
  const card = await clickZone(page, d, zone.id);
  const input = card.getByTestId('zone-target-input');
  await input.fill('47');
  await input.press('Enter');
  const edited = async () => {
    const i = (await design(request, roomId)).intents.find((x) => x.id === zone.id);
    return i ? [i.target.average, i.targetEdited] : null;
  };
  await expect.poll(edited).toEqual([47, true]);

  // a new proposal that asks for other levels: the edited target stays. With no API key the rules answer, and say so.
  await expect(async () => {
    const notice = page.getByRole('button', { name: 'Dismiss agent notice' });
    if (await notice.isVisible()) await notice.click();
    await expect(page.getByTestId('ai-issue')).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  const prompt = page.getByTestId('prompt-input');
  await prompt.click();
  await prompt.fill('Make the whole room brighter, about 60 fc, and cooler.');
  await page.getByTestId('propose-button').click();
  await expect(page.getByTestId('ai-issue')).toBeVisible({ timeout: 20_000 });
  await expect(async () => {
    const keep = page.getByTestId('proposal-keep');
    if (await keep.isVisible()) await keep.click();
    await expect(page.getByTestId('proposal-tag')).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  await expect(page.getByTestId('solving')).toHaveCount(0);
  await saved(page);
  await expect.poll(edited).toEqual([47, true]);
  await clickZone(page, await design(request, roomId), zone.id);
  await expect.poll(() => targetOf(page)).toBe(47);
});

test('Heat and 3D toggles; 3D focus follows the selection; Upload an IES file opens the library', async ({
  page,
  request,
}) => {
  const { d } = await open(request, page, 'Card tools');
  await clickZone(page, d, 'panel-1');

  const heat = page.getByTestId('tool-heat');
  await expect(heat).toHaveAttribute('aria-pressed', 'false');
  await heat.click();
  await expect(heat).toHaveAttribute('aria-pressed', 'true');
  await heat.click();
  await expect(heat).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('tool-3d').click();
  await expect(page.getByRole('region', { name: '3D view' })).toBeVisible();
  await expect(page.getByTestId('plan-canvas')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Focus on High minimum zone' })).toBeEnabled();
  await page.getByTestId('tool-3d').click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByRole('region', { name: '3D view' })).toHaveCount(0);

  const table = await openTable(page);
  await table.getByTestId('luminaire-cell').first().click();
  await page.getByTestId('luminaire-menu').getByTestId('upload-ies').click();
  const dialog = page.getByRole('dialog', { name: 'Project products' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('ies-input')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
