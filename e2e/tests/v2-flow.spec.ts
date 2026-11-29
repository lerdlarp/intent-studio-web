import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createRoom, demoRoom, roomBounds } from '../../packages/core/src/index';
import {
  CAFETERIA_PROMPT,
  accepted,
  clickZone,
  design,
  dragOnPlan,
  expectCanvasAt,
  numberIn,
  openRoom,
  openTable,
  project,
  propose,
  proposeAndKeep,
  saved,
  shownText,
  smallestZone,
  suggested,
  targetOf,
} from './zone';

// The v2 room screen end to end ("plan only, stripped down"): the plan is the page; a prompt in the bar proposes a
// dashed draft that Keep accepts (or Discard drops) as one undo step; a click on a zone opens its small card (target
// stepper, estimate, luminaire, one fix); + Zone and a drag open the new-zone card; the bar opens into the room table
// whose luminaire cell is a menu of products. Every illuminance number is labelled an estimate. No API key: every AI
// call takes the rules fallback.
test.use({ viewport: { width: 1440, height: 900 } });

const IES = fileURLToPath(new URL('../../packages/core/test/fixtures/ies/downlight-1995.ies', import.meta.url));
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first().click();
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true }).first().click();

test('cafeteria: propose, keep, edit a zone, draw a zone, room table, choose a product', async ({ page, request }) => {
  const { roomId } = await project(request, 'V2 flow', 'Cafeteria');
  const b = roomBounds(demoRoom('Cafeteria'));
  const size = `${Math.round(b.max.x - b.min.x)} × ${Math.round(b.max.y - b.min.y)} ft`;

  // a library product, so the luminaire menu has a real product to offer
  await page.goto('/');
  await page.getByRole('button', { name: /V2 flow/ }).click();
  const library = page.getByTestId('library');
  await library.getByTestId('ies-input').setInputFiles(IES);
  await expect(library.getByTestId('library-row')).toHaveCount(1);
  await page.getByRole('button', { name: /110 Cafeteria/ }).click();

  // 1 · start: the plan is the page, nothing covers it; no stepper, step panel or view pill
  const canvas = page.getByTestId('plan-canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await expectCanvasAt(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await expect(page.locator('[data-testid^="step-"]')).toHaveCount(0);
  await expect(page.locator('.step-panel, .view-pill, .selection-bar')).toHaveCount(0);
  const tools = page.getByTestId('plan-tools');
  for (const id of ['tool-zone', 'tool-heat', 'tool-3d']) await expect(tools.getByTestId(id)).toBeVisible();
  const bar = page.getByTestId('bottom-bar');
  const verdict = bar.getByTestId('verdict');
  await expect(verdict).toContainText('no lighting yet');
  await expect(verdict).toContainText(size);
  await expect(bar.getByTestId('prompt-input')).toHaveAttribute(
    'placeholder',
    'Describe the room, or change it in words',
  );
  await expect(bar.getByTestId('proposal-keep')).toHaveCount(0);

  // 2 · proposal: the draft lands on the plan as open (dashed) suggestions with a Proposal tag
  await propose(page, CAFETERIA_PROMPT);
  await expect.poll(async () => suggested(await design(request, roomId)).length).toBeGreaterThan(0);
  // open suggestions never count toward the verdict: until Keep, the room still has no lighting
  await expect(verdict).toContainText('no lighting yet');
  await page.getByTestId('proposal-keep').click();
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  await expect(page.getByTestId('proposal-discard')).toHaveCount(0);
  await expect
    .poll(async () => {
      const d = await design(request, roomId);
      return accepted(d).length > 0 && suggested(d).length === 0;
    })
    .toBe(true);
  // the verdict now counts zones on target, with muted totals labelled an estimate
  await expect(verdict).toContainText(/\d+ of \d+ zones? on target/);
  await expect(verdict).not.toContainText('no lighting yet');
  await expect(verdict).toContainText(/\d+ fixtures?/);
  await expect(verdict).toContainText('W/ft²');
  await expect(verdict).toContainText('estimate');
  const [n, m] = ((await verdict.textContent())!.match(/(\d+) of (\d+) zones?/) ?? []).slice(1).map(Number);
  expect(n!).toBeLessThanOrEqual(m!);
  await expect(page.getByTestId('solving')).toHaveCount(0);
  await saved(page);

  // 3 · edit a zone: one small card — target stepper, estimate, luminaire, the fix when it misses; nothing else
  let d = await design(request, roomId);
  const zone = smallestZone(d);
  const card = await clickZone(page, d, zone.id);
  await expect(card.getByTestId('zone-target-input')).toBeVisible();
  await expect(card.getByTestId('zone-target-minus')).toBeVisible();
  await expect(card.getByTestId('zone-estimate')).toContainText(/\d/);
  await expect(card.getByTestId('zone-estimate')).toContainText('fc');
  await expect(card).toContainText(/estimate/i);
  await expect(card).toContainText(/\d+ ×/); // "8 × [6″ downlight ▾] 1,500 lm"
  await expect(card.getByTestId('zone-luminaire-type')).toBeVisible(); // a one-click switch between types
  await expect(card.getByRole('slider')).toHaveCount(0);
  await expect(card.getByText(/More settings|Snap|Merge/)).toHaveCount(0);
  await expect(card.getByRole('button', { name: /delete|trash/i })).toHaveCount(0);
  const t0 = await targetOf(page);
  await card.getByTestId('zone-target-plus').click();
  await expect.poll(() => targetOf(page)).toBeGreaterThan(t0);
  const t1 = await targetOf(page);
  await expect
    .poll(async () => {
      const i = (await design(request, roomId)).intents.find((x) => x.id === zone.id)!;
      return [i.target.average, i.targetEdited];
    })
    .toEqual([t1, true]);
  const fix = card.getByTestId('zone-fix');
  if (await fix.isVisible()) {
    await expect(card).toContainText(/Short by [\d.]+ fc/);
    const before = JSON.stringify((await design(request, roomId)).intents.find((x) => x.id === zone.id));
    await fix.click();
    await expect
      .poll(async () => JSON.stringify((await design(request, roomId)).intents.find((x) => x.id === zone.id)))
      .not.toBe(before);
  }

  // 4 · add a zone: + Zone, drag, name it; the kind is guessed from the name
  const tool = page.getByTestId('tool-zone');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  const from = { x: b.min.x + 1.5, y: b.min.y + 1.5 };
  const to = { x: b.min.x + 9.5, y: b.min.y + 7.5 };
  await dragOnPlan(page, from, to);
  const newCard = page.getByTestId('new-zone-card');
  await expect(newCard).toBeVisible();
  const name = newCard.getByTestId('new-zone-name');
  await expect(name).toBeFocused();
  await name.fill('Exit path');
  await expect.poll(() => shownText(newCard.getByTestId('new-zone-kind'))).toContain('Path');
  expect(numberIn(await shownText(newCard.getByTestId('new-zone-target')))).toBeGreaterThan(0);
  await newCard.getByTestId('new-zone-add').click();
  await expect(newCard).toHaveCount(0);
  await expect
    .poll(async () => {
      const i = (await design(request, roomId)).intents.find((x) => x.label === 'Exit path');
      return i ? [i.kind, i.isSuggestion] : null;
    })
    .toEqual(['Path', false]);
  // no fixture count is asserted: a path drawn inside the lit cafeteria may need none of its own, because the zones
  // around it already light it to its target (the solver's neighbour light) and its trace says so
  d = await design(request, roomId);
  const added = d.intents.find((x) => x.label === 'Exit path')!;
  const xs = added.region.map((p) => p.x);
  const ys = added.region.map((p) => p.y);
  expect(Math.abs(Math.min(...xs) - from.x)).toBeLessThan(1.1);
  expect(Math.abs(Math.max(...xs) - to.x)).toBeLessThan(1.1);
  expect(Math.abs(Math.min(...ys) - from.y)).toBeLessThan(1.1);
  expect(Math.abs(Math.max(...ys) - to.y)).toBeLessThan(1.1);
  await saved(page);

  // 5 · room table: the bar opens upward into one table; the plan stays visible above it
  const table = await openTable(page);
  const rows = table.getByTestId('table-row');
  await expect(rows).toHaveCount(accepted(d).length);
  const row = table.locator(`[data-testid="table-row"][data-intent-id="${added.id}"]`);
  await expect(row).toContainText('Exit path');
  const plan = (await canvas.boundingBox())!;
  const barBox = (await bar.boundingBox())!;
  expect(plan.height).toBeGreaterThan(80);
  expect(plan.y).toBeLessThan(barBox.y);
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(900);
  // every illuminance number in the bar and table is labelled an estimate
  await expect(table).toContainText('Each zone is estimated at its own height');
  await expect(table).toContainText('Every value is an estimate');
  await expect(verdict).toContainText('estimate');
  for (const r of await rows.all()) await expect(r).toContainText(/\d/);
  await expect(table).toContainText('W/ft²');
  // clicking a row selects its zone on the plan
  await row.getByText('Exit path').first().click();
  await expect(page.getByTestId('zone-card')).toContainText('Exit path');

  // 6 · choose a product: the luminaire cell is a menu, library first
  const cell = table.locator(`[data-testid="luminaire-cell"][data-intent-id="${added.id}"]`);
  await cell.click();
  const menu = page.getByTestId('luminaire-menu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Choose for');
  await expect(menu).toContainText('becomes');
  await expect(menu.getByTestId('upload-ies')).toBeVisible();
  const options = menu.getByTestId('luminaire-option');
  expect(await options.count()).toBeGreaterThanOrEqual(2);
  const libOption = options.filter({ hasText: '6 inch downlight' });
  await expect(libOption).toHaveCount(1);
  await expect(options.first()).toContainText('6 inch downlight'); // project library ranks first
  await expect(libOption).not.toHaveAttribute('data-product-id', 'generic');
  await libOption.click();
  await expect(cell).toContainText('6 inch downlight');
  await expect(cell).not.toContainText('Generic');
  await expect
    .poll(async () => {
      const i = (await design(request, roomId)).intents.find((x) => x.id === added.id)!;
      return [i.product?.product.label.includes('6 inch downlight') ?? false, i.product?.agentPicked];
    })
    .toEqual([true, false]);
  if (await menu.isVisible()) await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  // Escape closes the menu without a change
  await cell.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(cell).toContainText('6 inch downlight');
  await saved(page);
});

test('empty room: discard a proposal (one undo step), then keep one (one undo step)', async ({ page, request }) => {
  const rect = [
    { x: 0, y: 0 },
    { x: 24, y: 0 },
    { x: 24, y: 20 },
    { x: 0, y: 20 },
  ];
  const room = createRoom({
    label: 'Blank studio',
    floor: [rect],
    ceilingGrid: { origin: { x: 0, y: 0 }, u: { x: 2, y: 0 }, v: { x: 0, y: 2 } },
  });
  const { roomId } = await project(request, 'V2 discard', room);
  await openRoom(page, 'V2 discard', /^Blank studio/);
  const canvas = page.getByTestId('plan-canvas');
  const box = (await canvas.boundingBox())!;
  await expectCanvasAt(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const verdict = page.getByTestId('verdict');
  await expect(verdict).toContainText('24 × 20 ft');
  await expect(verdict).toContainText('no lighting yet');

  const prompt = 'A small studio, bright and even, with a task table by the window.';
  await propose(page, prompt);
  await expect.poll(async () => suggested(await design(request, roomId)).length).toBeGreaterThan(0);

  // Discard drops every open suggestion at once
  await page.getByTestId('proposal-discard').click();
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  await expect(page.getByTestId('proposal-keep')).toHaveCount(0);
  await expect
    .poll(async () => {
      const d = await design(request, roomId);
      return [accepted(d).length, suggested(d).length];
    })
    .toEqual([0, 0]);
  await expect(verdict).toContainText('no lighting yet');
  // one undo step brings the whole proposal back
  await undo(page);
  await expect(page.getByTestId('proposal-tag')).toBeVisible();
  await expect.poll(async () => suggested(await design(request, roomId)).length).toBeGreaterThan(0);
  await page.getByTestId('proposal-discard').click();
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);

  // Keep accepts every open suggestion at once; one undo step takes it back to the open proposal
  await proposeAndKeep(page, prompt);
  const kept = accepted(await design(request, roomId)).length;
  expect(kept).toBeGreaterThan(0);
  await expect.poll(async () => suggested(await design(request, roomId)).length).toBe(0);
  await undo(page);
  await expect
    .poll(async () => {
      const d = await design(request, roomId);
      return [accepted(d).length, suggested(d).length > 0];
    })
    .toEqual([0, true]);
  await expect(page.getByTestId('proposal-tag')).toBeVisible();
  await redo(page);
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  await expect.poll(async () => accepted(await design(request, roomId)).length).toBe(kept);
  await expect(verdict).toContainText(/\d+ of \d+ zones? on target/);
  await saved(page);
});
