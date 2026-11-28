import { CAFETERIA_PROMPT, clickZone, design, proposeAndKeep, smallestZone, targetOf } from './zone';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EMPTY_UUID, demoRoom } from '../../packages/core/src/index';

// Phase 6 performance: (1) solveAll + quick estimate on the browser main thread for every demo room (the plan moves
// the solver to a worker when a solve takes > 50 ms); (2) rapid target edits on the largest room (ten presses of the
// zone card's + stepper): main-thread long tasks while the edits are solved, and the time until they settle and save. Timings are written to
// e2e/test-results/perf/timings.json and printed.
const OUT = fileURLToPath(new URL('../test-results/perf/', import.meta.url));

interface SolveTiming {
  room: string;
  intents: number;
  fixtures: number;
  solveMedian: number;
  solveMax: number;
  estimateMedian: number;
}

async function project(request: APIRequestContext, name: string): Promise<string> {
  const p = await (await request.post('/api/projects', { data: { name } })).json();
  const r = await request.post(`/api/projects/${p.id}/rooms`, {
    data: { room: { ...demoRoom('Cafeteria'), id: EMPTY_UUID }, sourceAssetId: null },
  });
  expect(r.ok()).toBe(true);
  return (await r.json()).id;
}

test('solve timings per demo room; rapid target edits stay responsive', async ({ page, request }) => {
  mkdirSync(OUT, { recursive: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Open a demo room' })).toBeVisible();
  const timings = await page.evaluate(async () => {
    const m = (await import(/* @vite-ignore */ '/src/state/perf.ts' as string)) as {
      timeSolves(reps?: number): SolveTiming[];
    };
    return m.timeSolves(7);
  });
  expect(timings).toHaveLength(4);
  for (const t of timings) expect(t.fixtures).toBeGreaterThan(0);

  const roomId = await project(request, 'Perf edits');
  await page.goto('/');
  await page.getByRole('button', { name: /Perf edits/ }).click();
  await page.getByRole('button', { name: /110 Cafeteria/ }).click();
  await expect(page.getByTestId('plan-canvas')).toBeVisible();
  await proposeAndKeep(page, CAFETERIA_PROMPT);
  const d = await design(request, roomId);
  const zoneId = smallestZone(d).id;
  const card = await clickZone(page, d, zoneId);
  const plus = card.getByTestId('zone-target-plus');
  const t0Target = await targetOf(page);
  await expect(page.getByTestId('solving')).toHaveCount(0);

  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push(e.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await plus.focus();
  const t0 = Date.now();
  for (let k = 0; k < 10; k++) await page.keyboard.press('Enter', { delay: 0 });
  await expect.poll(() => targetOf(page)).toBeGreaterThan(t0Target);
  const inputMs = Date.now() - t0;
  // settled: no solve pending, the room saved with the last target
  await expect(page.getByTestId('solving')).toHaveCount(0);
  const last = await targetOf(page);
  await expect
    .poll(async () => (await design(request, roomId)).intents.find((i) => i.id === zoneId)?.target.average)
    .toBe(last);
  const settledMs = Date.now() - t0;
  const longTasks = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);

  const report = {
    timings,
    edits: {
      presses: 10,
      inputMs,
      settledMs,
      longTasks: longTasks.length,
      longestTaskMs: Math.max(0, ...longTasks),
      totalLongMs: longTasks.reduce((a, b) => a + b, 0),
    },
  };
  writeFileSync(OUT + 'timings.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
});
