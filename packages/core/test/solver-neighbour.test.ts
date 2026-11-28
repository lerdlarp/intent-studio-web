// SolveOptions.neighbourLight: an ambient, task or path zone that the other zones already light to its target places
// no fixtures of its own, and places again once they no longer do. Off by default (golden parity keeps the spec solver).
import { describe, expect, it } from 'vitest';
import { demoRoom } from '../src/fixtures/demo-rooms';
import { estimate } from '../src/estimate';
import type { DemoRoomName } from '../src/fixtures/demo-rooms';
import type { RoomDesign } from '../src/model';
import { productOf } from '../src/products';
import { solveAll } from '../src/solver';
import { seed } from '../src/suggestions';

const APP = { prioritizeTaskZones: true, avoidWallWashOverlap: true };

function solved(name: DemoRoomName, neighbourLight: boolean): RoomDesign {
  const room = demoRoom(name);
  const intents = seed(room).map((s) => ({ ...s, isSuggestion: false }));
  const d: RoomDesign = { room, intents, removedExisting: [], calculation: null, revision: 0 };
  solveAll(d, { ...APP, neighbourLight });
  return d;
}

describe('solver: neighbour light', () => {
  it('the lobby entry path, already lit by the zones around it, places none of its own', () => {
    const off = solved('Lobby', false);
    const on = solved('Lobby', true);
    const pathOff = off.intents.find((i) => i.kind === 'Path')!;
    const pathOn = on.intents.find((i) => i.kind === 'Path')!;
    expect(pathOff.fixtures.length).toBeGreaterThan(0);
    expect(pathOn.fixtures).toHaveLength(0);
    expect(pathOn.trace.join(' ')).toMatch(/already light it to .* so it adds no fixtures of its own/);
    // and the path ends nearer its maximum than with its own fixtures
    const max = pathOn.target.maximum!;
    expect(estimate(on, pathOn, productOf).average - max).toBeLessThan(estimate(off, pathOff, productOf).average - max);
  });

  it('the zone still meets its target from the light around it', () => {
    const on = solved('DataHall', true);
    for (const i of on.intents.filter((x) => x.fixtures.length === 0 && x.kind === 'Task')) {
      const e = estimate(on, i, productOf);
      expect(e.average).toBeGreaterThanOrEqual(i.target.minimum!);
    }
  });

  it('places again once the zones around it no longer light it', () => {
    const on = solved('Lobby', true);
    const path = on.intents.find((i) => i.kind === 'Path')!;
    expect(path.fixtures).toHaveLength(0);
    for (const i of on.intents) if (i !== path) i.isSuggestion = true; // the neighbours drop out
    solveAll(on, { ...APP, neighbourLight: true });
    expect(path.fixtures.length).toBeGreaterThan(0);
  });

  it('keeps fixtures you moved and counts you set', () => {
    const room = demoRoom('Lobby');
    const intents = seed(room).map((s) => ({ ...s, isSuggestion: false }));
    const d: RoomDesign = { room, intents, removedExisting: [], calculation: null, revision: 0 };
    solveAll(d, { ...APP, neighbourLight: false });
    const path = d.intents.find((i) => i.kind === 'Path')!;
    path.fixtures[0]!.pinned = true;
    const pinned = { ...path.fixtures[0]!.center };
    solveAll(d, { ...APP, neighbourLight: true });
    expect(path.fixtures.some((f) => f.pinned && f.center.x === pinned.x && f.center.y === pinned.y)).toBe(true);
    path.fixtures = [];
    path.behavior.quantity = 2;
    solveAll(d, { ...APP, neighbourLight: true });
    expect(path.fixtures).toHaveLength(2);
  });

  it('is deterministic', () => {
    const a = solved('Cafeteria', true);
    const b = solved('Cafeteria', true);
    const where = (d: RoomDesign) => d.intents.map((i) => i.fixtures.map((f) => [f.center, f.height, f.mount]));
    expect(where(a)).toEqual(where(b));
  });
});
