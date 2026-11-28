import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createFixture,
  createIntent,
  createRoom,
  office,
  roomBounds,
  type LightingIntent,
} from '../../packages/core/src/index';
import { furnish, officeRoom, toGlb } from '../../packages/scene/test/helpers';
import {
  OFFICE_PROMPT,
  accepted,
  clickZone,
  design,
  dragOnPlan,
  numberIn,
  openRoom,
  openTable,
  planToPage,
  project,
  proposeAndKeep,
  saved,
  scaleOf,
  shownText,
  type Design,
} from './zone';

// The plan in v2: + Zone and a drag open the new-zone card (Escape cancels); a hand-moved fixture stays where it was
// dropped and pinned through a re-solve, with undo / redo; Delete on a selected fixture removes only the fixture; a
// click on a zone opens its card beside it; the unit toggle (when the header has one) changes the display only; and
// the Phase 2 gate: import a GLB → confirm → reload → persists.
//
// Each test works in its own project, so it never races the smoke test (which uses the shared "Demo rooms" project).
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const SCREENSHOT = fileURLToPath(new URL('../../docs/screenshots/phase3-plan.png', import.meta.url));
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first().click();
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true }).first().click();

test('+ Zone: drag, name and add a zone; Escape cancels; heat overlay', async ({ page, request }) => {
  const { roomId } = await project(request, 'Plan draw');
  await openRoom(page, 'Plan draw', /204 Open office/);
  await proposeAndKeep(page, OFFICE_PROMPT);
  const n = accepted(await design(request, roomId)).length;
  const b = roomBounds(office());
  const from = { x: b.min.x + 1, y: b.min.y + 1 };
  const to = { x: b.min.x + 7, y: b.min.y + 5 };

  const tool = page.getByTestId('tool-zone');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByTestId('new-zone-card');

  // Escape cancels: no zone is added
  await dragOnPlan(page, from, to);
  await expect(card).toBeVisible();
  await expect(card.getByTestId('new-zone-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);

  // drag again, name it, add it: the solver places its fixtures
  if ((await tool.getAttribute('aria-pressed')) !== 'true') await tool.click();
  await dragOnPlan(page, from, to);
  await expect(card).toBeVisible();
  await card.getByTestId('new-zone-name').fill('Reading corner');
  expect((await shownText(card.getByTestId('new-zone-kind'))).trim()).not.toBe('');
  expect(numberIn(await shownText(card.getByTestId('new-zone-target')))).toBeGreaterThan(0);
  await card.getByTestId('new-zone-add').click();
  await expect(card).toHaveCount(0);
  await expect
    .poll(async () => {
      const d = await design(request, roomId);
      const z = d.intents.find((i) => i.label === 'Reading corner');
      return [accepted(d).length, z ? !z.isSuggestion && z.fixtures.length > 0 : false];
    })
    .toEqual([n + 1, true]);
  await saved(page);

  // heat overlay on and off
  const heat = page.getByTestId('tool-heat');
  await heat.click();
  await expect(heat).toHaveAttribute('aria-pressed', 'true');
  mkdirSync(fileURLToPath(new URL('../../docs/screenshots/', import.meta.url)), { recursive: true });
  await page.mouse.move(0, 0);
  await page.screenshot({ path: SCREENSHOT, fullPage: false });
  await heat.click();
  await expect(heat).toHaveAttribute('aria-pressed', 'false');
});

test('drag a fixture: it stays where dropped and pinned after a re-solve; undo / redo', async ({ page, request }) => {
  const { roomId } = await project(request, 'Plan drag');
  await openRoom(page, 'Plan drag', /204 Open office/);
  await proposeAndKeep(page, OFFICE_PROMPT);

  const before = await design(request, roomId);
  const ambient = before.intents.find((i) => i.kind === 'Ambient' && !i.isSuggestion && i.fixtures.length > 0)!;
  const f = ambient.fixtures[0]!;
  const scale = await scaleOf(page);
  const from = await planToPage(page, f.center);
  const d = { x: 2 * scale, y: -1.5 * scale }; // 2 ft east, 1.5 ft north
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + d.x / 2, from.y + d.y / 2, { steps: 4 });
  await page.mouse.move(from.x + d.x, from.y + d.y, { steps: 4 });
  await page.mouse.up();
  const drop = { x: f.center.x + 2, y: f.center.y + 1.5 };

  const where = async () => {
    const i = (await design(request, roomId)).intents.find((x) => x.id === ambient.id)!;
    const m = i.fixtures.find((x) => x.id === f.id);
    return m && m.pinned && i.handTuned ? m.center : null;
  };
  // dropped near the pointer (a ceiling-grid snap may move it to the nearest tile centre)
  await expect.poll(async () => (await where()) !== null).toBe(true);
  const moved = (await where())!;
  expect(Math.abs(moved.x - drop.x)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(moved.y - drop.y)).toBeLessThanOrEqual(1.5);
  expect(Math.hypot(moved.x - f.center.x, moved.y - f.center.y)).toBeGreaterThan(1);

  // a re-solve: raise another zone's target in its card
  const task = before.intents.find((i) => i.kind === 'Task' && !i.isSuggestion)!;
  const card = await clickZone(page, before, task.id);
  const target0 = (await design(request, roomId)).intents.find((i) => i.id === task.id)!.target.average;
  await card.getByTestId('zone-target-plus').click();
  await expect
    .poll(async () => (await design(request, roomId)).intents.find((i) => i.id === task.id)!.target.average)
    .not.toBe(target0);
  const target1 = (await design(request, roomId)).intents.find((i) => i.id === task.id)!.target.average;
  await expect(page.getByTestId('solving')).toHaveCount(0);
  await expect.poll(where).toEqual(moved);

  // undo the target change and the move; redo both
  await undo(page);
  await undo(page);
  await expect
    .poll(async () => {
      const i = (await design(request, roomId)).intents.find((x) => x.id === ambient.id)!;
      return (
        !i.handTuned &&
        i.fixtures.every((x) => !x.pinned) &&
        i.fixtures.some((x) => x.center.x === f.center.x && x.center.y === f.center.y)
      );
    })
    .toBe(true);
  await expect
    .poll(async () => (await design(request, roomId)).intents.find((i) => i.id === task.id)!.target.average)
    .toBe(target0);
  await redo(page);
  await redo(page);
  await expect.poll(where).toEqual(moved);
  await expect
    .poll(async () => (await design(request, roomId)).intents.find((i) => i.id === task.id)!.target.average)
    .toBe(target1);
});

test('Delete on a selected fixture removes only the fixture; undo, redo and reload', async ({ page, request }) => {
  const rect = (x: number, y: number, w: number, h: number) => [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  const room = createRoom({
    label: 'Studio',
    floor: [rect(0, 0, 24, 20)],
    ceilingGrid: { origin: { x: 0, y: 0 }, u: { x: 2, y: 0 }, v: { x: 0, y: 2 } },
  });
  const { roomId } = await project(request, 'Plan fixture', room);
  const make = (id: string, label: string, x: number): LightingIntent =>
    createIntent({
      id,
      label,
      kind: 'Ambient',
      region: rect(x, 2, 8, 8),
      handTuned: true,
      fixtures: [createFixture({ intentId: id, center: { x: x + 3, y: 5 }, height: 9, mount: 'ceiling' })],
    });
  const intents = [make('zone-a', 'North zone', 2), make('zone-b', 'South zone', 12)];
  expect(
    (await request.put(`/api/rooms/${roomId}/design`, { data: { revision: 0, intents, removedExisting: [] } })).ok(),
  ).toBe(true);
  const read = async (): Promise<Design> => design(request, roomId);
  const count = async () => (await read()).intents.find((i) => i.id === 'zone-a')?.fixtures.length;
  await openRoom(page, 'Plan fixture', /^Studio/);

  const at = await planToPage(page, { x: 5, y: 5 });
  await page.mouse.click(at.x, at.y);
  await page.getByTestId('plan-canvas').focus();
  await page.keyboard.press('Delete');
  await expect.poll(count).toBe(0);
  expect((await read()).intents.map((i) => i.id).sort()).toEqual(['zone-a', 'zone-b']);
  await undo(page);
  await expect.poll(count).toBe(1);
  await redo(page);
  await expect.poll(count).toBe(0);
  await saved(page);

  await page.reload();
  await page.getByRole('button', { name: /Plan fixture/ }).click();
  await page.getByRole('button', { name: /^Studio/ }).click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  const table = await openTable(page);
  await expect(table.getByTestId('table-row')).toHaveCount(2);
  await expect(table.locator('[data-testid="table-row"][data-intent-id="zone-a"]')).toContainText('North zone');
  expect(await count()).toBe(0);
});

test('a click on a zone opens its card beside it; another zone switches the card', async ({ page, request }) => {
  const { roomId } = await project(request, 'Plan card');
  await openRoom(page, 'Plan card', /204 Open office/);
  await proposeAndKeep(page, OFFICE_PROMPT);
  const d = await design(request, roomId);
  const zones = accepted(d).filter((i) => i.region.length >= 3 && i.kind !== 'Ambient');
  expect(zones.length).toBeGreaterThanOrEqual(2);
  const [first, second] = [zones[0]!, zones[1]!];

  const card = await clickZone(page, d, first.id);
  // anchored at the zone: its middle is within reach of the zone's outline on screen
  const pts = await Promise.all(first.region.map((p) => planToPage(page, p)));
  const [x0, x1] = [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x))];
  const [y0, y1] = [Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y))];
  const box = (await card.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  expect(cx).toBeGreaterThan(x0 - 300);
  expect(cx).toBeLessThan(x1 + 300);
  expect(cy).toBeGreaterThan(y0 - 300);
  expect(cy).toBeLessThan(y1 + 300);

  await clickZone(page, d, second.id);
  await expect(page.getByTestId('zone-card')).toHaveCount(1);
  await expect(page.getByTestId('zone-card')).toContainText(second.label);
  await expect(page.getByTestId('zone-card')).not.toContainText(first.label);
});

test('unit toggle changes the display only', async ({ page, request }) => {
  const { roomId } = await project(request, 'Plan units');
  await openRoom(page, 'Plan units', /204 Open office/);
  test.skip((await page.getByText('m · lx').count()) === 0, 'this header has no unit toggle');
  await proposeAndKeep(page, OFFICE_PROMPT);
  const saved0 = JSON.stringify(await design(request, roomId));
  const table = await openTable(page);
  await expect(table).toContainText('fc');

  await page.getByText('m · lx').click();
  await expect(table).toContainText('lx');
  await page.getByText('ft · fc').click();
  await expect(table).toContainText('fc');
  await saved(page);
  expect(JSON.stringify(await design(request, roomId))).toBe(saved0); // model (and revision) unchanged
});

test('Phase 2 gate: import a GLB, confirm the room, reload, the room persists', async ({ page }) => {
  const scene = officeRoom();
  furnish(scene);
  const glb = Buffer.from(await toGlb(scene));

  await page.goto('/');
  await page.getByPlaceholder('New project name').fill('Imported GLB');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('button', { name: 'Import a 3D scene…' }).click();
  await page
    .locator('input[type=file][accept^=".glb"]')
    .setInputFiles({ name: 'office-fixture.glb', mimeType: 'model/gltf-binary', buffer: glb });
  const label = page.getByRole('textbox', { name: 'Label' }).first();
  await expect(label).toBeVisible({ timeout: 30_000 });
  await label.fill('Imported office');
  await page.getByRole('button', { name: /^Create room/ }).click();

  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('verdict')).toContainText('30 × 20 ft');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Imported office');

  await page.reload();
  await page.getByRole('button', { name: /Imported GLB/ }).click();
  await expect(page.getByRole('button', { name: /Imported office/ })).toContainText('imported');
  await page.getByRole('button', { name: /Imported office/ }).click();
  // an empty design: the plan, no lighting yet, ready for a prompt or + Zone
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('verdict')).toContainText('30 × 20 ft');
  await expect(page.getByTestId('verdict')).toContainText('no lighting yet');
  await expect(page.getByTestId('prompt-input')).toBeVisible();
});
