// Shared helpers for the v2 room screen ("plan only, stripped down"): the plan, the PlanTools group (+ Zone, Heat, 3D),
// the BottomBar (prompt, verdict, Keep / Discard, Table), the zone card, the new-zone card and the room table. Tests
// read the saved design through the server API (GET /api/rooms/:id/design); the app exposes no window test hooks.
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { EMPTY_UUID, demoRoom, type DemoRoomName, type StudioRoom } from '../../packages/core/src/index';

export interface P2 {
  x: number;
  y: number;
}
export interface Fixture {
  id: string;
  center: P2;
  pinned: boolean;
}
export interface Intent {
  id: string;
  kind: string;
  label: string;
  isSuggestion: boolean;
  handTuned: boolean;
  targetEdited: boolean;
  target: { minimum: number | null; average: number | null; maximum: number | null };
  behavior: { density: number; cct?: number | null };
  cctSuggested?: boolean;
  product: { product: { label: string; lumens: number; ies?: unknown }; agentPicked: boolean } | null;
  fixtures: Fixture[];
  region: P2[];
}
export interface Design {
  revision: number;
  intents: Intent[];
}

/** The prompt the mockups use for the cafeteria. */
export const CAFETERIA_PROMPT =
  'A cafeteria for social dining. Warm, with a bright servery counter and a lit menu wall.';
export const OFFICE_PROMPT = 'An open office for focused desk work, with a lit brand wall.';

/** A project of its own holding a copy of a demo room (or a given room), so tests never race each other. */
export async function project(
  request: APIRequestContext,
  name: string,
  room: DemoRoomName | StudioRoom = 'Office',
): Promise<{ projectId: string; roomId: string }> {
  const p = await (await request.post('/api/projects', { data: { name } })).json();
  const r = await request.post(`/api/projects/${p.id}/rooms`, {
    data: { room: typeof room === 'string' ? { ...demoRoom(room), id: EMPTY_UUID } : room, sourceAssetId: null },
  });
  expect(r.ok()).toBe(true);
  return { projectId: p.id, roomId: (await r.json()).id };
}

export const design = async (request: APIRequestContext, roomId: string): Promise<Design> =>
  (await request.get(`/api/rooms/${roomId}/design`)).json();
export const accepted = (d: Design): Intent[] => d.intents.filter((i) => !i.isSuggestion);
export const suggested = (d: Design): Intent[] => d.intents.filter((i) => i.isSuggestion);
export const intentNamed = async (request: APIRequestContext, roomId: string, label: string) =>
  (await design(request, roomId)).intents.find((i) => i.label === label);

/** The header's save status reads exactly "Saved" ("Not saved" and "Unsaved changes" do not count). */
export const saved = (page: Page) =>
  expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 15_000 });

/** Home → project → room; the plan and the bar show. */
export async function openRoom(page: Page, projectName: string, roomLabel: RegExp): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(projectName) }).click();
  await page.getByRole('button', { name: roomLabel }).click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await expect(page.getByTestId('bottom-bar')).toBeVisible();
}

/** Types a prompt in the bar and proposes; waits for the Proposal tag on the plan. */
export async function propose(page: Page, text: string): Promise<void> {
  const input = page.getByTestId('prompt-input');
  await input.click();
  await input.fill(text);
  await expect(page.getByTestId('propose-button')).toBeVisible();
  await page.getByTestId('propose-button').click();
  await expect(page.getByTestId('proposal-tag')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('proposal-keep')).toBeVisible();
  await expect(page.getByTestId('proposal-discard')).toBeVisible();
}

/** Proposes and keeps; waits for the proposal to close, the solver to settle and the room to save. */
export async function proposeAndKeep(page: Page, text: string): Promise<void> {
  await propose(page, text);
  await page.getByTestId('proposal-keep').click();
  await expect(page.getByTestId('proposal-tag')).toHaveCount(0);
  await expect(page.getByTestId('proposal-keep')).toHaveCount(0);
  await expect(page.getByTestId('verdict')).toContainText(/\d+ of \d+ zones? on target/);
  await expect(page.getByTestId('solving')).toHaveCount(0);
  await saved(page);
}

/** First number in a string ("40 fc" → 40), NaN when none. */
export const numberIn = (t: string | null): number =>
  Number(/-?\d+(?:[.,]\d+)?/.exec(t ?? '')?.[0]?.replace(',', '.') ?? NaN);

/** What a select-like control shows: the selected option of a native select, an input's value, otherwise its text. */
export async function shownText(control: Locator): Promise<string> {
  return control.evaluate((el) =>
    el instanceof HTMLSelectElement
      ? (el.selectedOptions[0]?.textContent ?? el.value)
      : el instanceof HTMLInputElement
        ? el.value
        : (el.textContent ?? ''),
  );
}

/** The zone card's target, as a number. */
export const targetOf = async (page: Page): Promise<number> =>
  numberIn(await shownText(page.getByTestId('zone-target-input')));

/** Page (CSS px) position of a plan point, from the canvas view transform (data-scale / data-ox / data-oy). */
export async function planToPage(page: Page, p: P2): Promise<P2> {
  const canvas = page.getByTestId('plan-canvas');
  const box = (await canvas.boundingBox())!;
  const [scale, ox, oy] = await Promise.all(
    ['data-scale', 'data-ox', 'data-oy'].map(async (a) => Number(await canvas.getAttribute(a))),
  );
  return { x: box.x + ox! + p.x * scale!, y: box.y + oy! - p.y * scale! };
}
export const scaleOf = async (page: Page): Promise<number> =>
  Number(await page.getByTestId('plan-canvas').getAttribute('data-scale'));

/** The plan canvas is the topmost element at a page point (no card, bar, tag or legend covers it). */
export async function expectCanvasAt(page: Page, at: P2): Promise<void> {
  const top = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-testid') ?? null,
    at,
  );
  expect(top, `the plan is not covered at ${Math.round(at.x)},${Math.round(at.y)}`).toBe('plan-canvas');
}

export const areaOf = (r: P2[]): number =>
  Math.abs(r.reduce((t, p, k) => t + p.x * r[(k + 1) % r.length]!.y - r[(k + 1) % r.length]!.x * p.y, 0)) / 2;
function inside(r: P2[], p: P2): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!;
    const b = r[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Plan points that pick this zone on a click — inside it and in no smaller zone — farthest from any fixture first. */
export function zonePoints(d: Design, id: string): P2[] {
  const zone = d.intents.find((i) => i.id === id)!;
  expect(zone.region.length, `zone ${zone.label} is an area`).toBeGreaterThanOrEqual(3);
  const own = areaOf(zone.region);
  const fixtures = d.intents.flatMap((i) => i.fixtures.map((f) => f.center));
  const xs = zone.region.map((p) => p.x);
  const ys = zone.region.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const out: { p: P2; score: number }[] = [];
  const n = 24;
  for (let a = 1; a < n; a++)
    for (let b = 1; b < n; b++) {
      const p = { x: x0 + ((x1 - x0) * a) / n, y: y0 + ((y1 - y0) * b) / n };
      if (!inside(zone.region, p)) continue;
      const smaller = d.intents.some(
        (i) => i.id !== id && i.region.length >= 3 && areaOf(i.region) <= own && inside(i.region, p),
      );
      if (!smaller) out.push({ p, score: Math.min(1e9, ...fixtures.map((f) => Math.hypot(f.x - p.x, f.y - p.y))) });
    }
  expect(out.length, `a clickable point in ${zone.label}`).toBeGreaterThan(0);
  return out.sort((a, b) => b.score - a.score).map((o) => o.p);
}

/** Clicks a zone on the plan where nothing covers it (an open card may) and waits for its zone card. */
export async function clickZone(page: Page, d: Design, id: string): Promise<Locator> {
  const zone = d.intents.find((i) => i.id === id)!;
  let at: P2 | null = null;
  for (const p of zonePoints(d, id).slice(0, 40)) {
    const s = await planToPage(page, p);
    const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-testid'), s);
    if (top === 'plan-canvas') {
      at = s;
      break;
    }
  }
  expect(at, `an uncovered point of ${zone.label} on the plan`).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
  const card = page.getByTestId('zone-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText(zone.label);
  return card;
}

/**
 * The smallest accepted area zone that takes an average target (a click on it is unambiguous). Keep-dim zones are left
 * out: their stepper sets an upper limit, not an average.
 */
export const smallestZone = (d: Design): Intent =>
  accepted(d)
    .filter((i) => i.region.length >= 3 && i.kind !== 'KeepDim')
    .sort((a, b) => areaOf(a.region) - areaOf(b.region))[0]!;

/** Drags on the plan between two plan points (a rectangle with + Zone on, or a fixture with it off). */
export async function dragOnPlan(page: Page, from: P2, to: P2): Promise<void> {
  const a = await planToPage(page, from);
  const b = await planToPage(page, to);
  await expectCanvasAt(page, a);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Opens the room table in the bar (if it is closed). */
export async function openTable(page: Page): Promise<Locator> {
  const table = page.getByTestId('room-table');
  if (!(await table.isVisible())) await page.getByTestId('table-toggle').click();
  await expect(table).toBeVisible();
  return table;
}

/** Console errors and uncaught page errors while the test runs. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
