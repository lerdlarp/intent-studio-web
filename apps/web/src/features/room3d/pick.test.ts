import { describe, expect, it } from 'vitest';
import { createRoom, zoneShape, type RoomDesign, type StudioRoom } from '@intent-studio/core';
import { paintedIntent, WALL_SPAN_KINDS } from '../../state/paint';
import { MIN_WALL_SPAN, pickWall, pickZone, wallSpan, type Ray } from './pick';

const box = (w = 20, d = 10, h = 9): StudioRoom =>
  createRoom({
    ceilingHeight: h,
    floor: [
      [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: d },
        { x: 0, y: d },
      ],
    ],
    walls: [
      { index: 0, start: { x: 0, y: 0 }, end: { x: w, y: 0 }, inward: { x: 0, y: 1 }, top: 0, openings: [] },
      { index: 1, start: { x: w, y: 0 }, end: { x: w, y: d }, inward: { x: -1, y: 0 }, top: 0, openings: [] },
      { index: 2, start: { x: w, y: d }, end: { x: 0, y: d }, inward: { x: 0, y: -1 }, top: 0, openings: [] },
      { index: 3, start: { x: 0, y: d }, end: { x: 0, y: 0 }, inward: { x: 1, y: 0 }, top: 0, openings: [] },
    ],
  });

const design = (room: StudioRoom): RoomDesign => ({
  room,
  intents: [],
  removedExisting: [],
  calculation: null,
  revision: 0,
});

/** A ray from the room centre at eye height towards (x, y, z). */
const towards = (x: number, y: number, z: number, from = { x: 10, y: 5, z: 5.5 }): Ray => {
  const d = { x: x - from.x, y: y - from.y, z: z - from.z };
  const n = Math.hypot(d.x, d.y, d.z);
  return { origin: from, dir: { x: d.x / n, y: d.y / n, z: d.z / n } };
};

describe('3D picking', () => {
  it('meets a wall face from inside, never from behind', () => {
    const room = box();
    const hit = pickWall(room, towards(6, 0, 4))!;
    expect(hit.wall).toBe(0);
    expect(hit.along).toBeCloseTo(6, 9);
    expect(hit.z).toBeCloseTo(4, 9);
    // from outside, through the (faded) south wall: the north wall is the first face met from inside
    const outside = towards(10, 10, 4, { x: 10, y: -20, z: 4 });
    expect(pickWall(room, outside)!.wall).toBe(2);
    // over the top of the walls
    expect(pickWall(room, towards(10, 0, 30))).toBeNull();
  });

  it('a click on a wall zone selects it, a click on the floor selects the floor zone under it', () => {
    const room = box();
    const d = design(room);
    const wash = paintedIntent(room, 'WallWash', {
      wallSpan: { wallIndex: 0, from: { x: 4, y: 0 }, to: { x: 12, y: 0 }, bottom: 2, top: 8 },
    })!;
    const ambient = paintedIntent(room, 'Ambient', {
      region: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
        { x: 0, y: 10 },
      ],
    })!;
    d.intents = [ambient, wash];
    expect(pickZone(d, towards(8, 0, 5))).toBe(wash.id);
    // the wall beside the wash is no zone: nothing behind it counts either
    expect(pickZone(d, towards(16, 0, 5))).toBeNull();
    // looking down at the floor
    expect(pickZone(d, towards(10, 6, 0))).toBe(ambient.id);
  });

  it('a drag across a wall makes a span clamped to the wall, a click a minimum span', () => {
    const room = box();
    const a = pickWall(room, towards(6, 0, 3))!;
    const b = pickWall(room, towards(14, 0, 7))!;
    const s = wallSpan(room, 0, a, b)!;
    expect(s.from.x).toBeCloseTo(6, 9);
    expect(s.to.x).toBeCloseTo(14, 9);
    expect(s.bottom).toBeCloseTo(3, 9);
    expect(s.top).toBeCloseTo(7, 9);
    const click = wallSpan(room, 0, a, a)!;
    expect(click.to.x - click.from.x).toBeCloseTo(MIN_WALL_SPAN, 9);
    expect([click.bottom, click.top]).toEqual([2, 8]); // a flat drag keeps the default band
    const edge = pickWall(room, towards(0.5, 0, 4))!;
    const clamped = wallSpan(room, 0, edge, edge)!;
    expect(clamped.from.x).toBeCloseTo(0, 9);
    expect(clamped.to.x).toBeCloseTo(MIN_WALL_SPAN, 9);
  });

  it('every wall-span kind makes a vertical zone on that wall at the drawn band', () => {
    const room = box();
    const span = { wallIndex: 0, from: { x: 4, y: 0 }, to: { x: 12, y: 0 }, bottom: 3, top: 7 };
    for (const kind of WALL_SPAN_KINDS) {
      const i = paintedIntent(room, kind, { wallSpan: span })!;
      expect(i.wallIndex).toBe(0);
      expect(i.plane).toMatchObject({ kind: 'Vertical', bottom: 3, top: 7, inferred: false });
      const shape = zoneShape(design(room), i)!;
      expect(shape.kind).toBe('Vertical');
      if (shape.kind !== 'Vertical') continue;
      expect(shape.bottom).toBe(3);
      expect(shape.top).toBe(7);
      if (kind !== 'Accent') {
        expect(Math.min(shape.from.x, shape.to.x)).toBeCloseTo(4, 9);
        expect(Math.max(shape.from.x, shape.to.x)).toBeCloseTo(12, 9);
      }
    }
    expect(paintedIntent(room, 'Ambient', { wallSpan: span })).toBeNull();
    expect(paintedIntent(room, 'WallWash', { wallSpan: { ...span, wallIndex: 9 } })).toBeNull();
    expect(paintedIntent(room, 'WallWash', { wallSpan: { ...span, top: 3.2 } })).toBeNull();
  });
});

describe('3D heat on wall zones', () => {
  it('lifts toward the room, from the estimate and from the full calculation', async () => {
    const { DEMO_INTENTS, applyRoomIntent, calculate, demoRoom, seed, solveAll } = await import('@intent-studio/core');
    const { designHeat, calcDesignHeat } = await import('./heat');
    const { heatLift, planToThree } = await import('./describe');
    const room = demoRoom('Office');
    const { intents } = applyRoomIntent(room, seed(room), DEMO_INTENTS.Office);
    const d: RoomDesign = { ...design(room), intents: intents.map((i) => ({ ...i, isSuggestion: false })) };
    solveAll(d, { prioritizeTaskZones: true, avoidWallWashOverlap: true, neighbourLight: true });
    const walls = d.intents.filter((i) => zoneShape(d, i)?.kind === 'Vertical');
    expect(walls.length).toBeGreaterThan(0);
    for (const heat of [designHeat(d), calcDesignHeat(calculate(d))]) {
      for (const w of walls) {
        const h = heat.get(w.id)!;
        expect(h).toBeDefined();
        const r = h.raster;
        const at = (p: { x: number; y: number; z: number }) => planToThree(p.x, p.y, p.z);
        const e = heatLift(at(r.origin), at(r.uEnd), at(r.vEnd), h.normal);
        const shape = zoneShape(d, w)!;
        if (shape.kind !== 'Vertical') continue;
        const inward = planToThree(shape.inward.x, shape.inward.y, 0);
        expect(e[0] * inward[0] + e[2] * inward[2]).toBeGreaterThan(0.99);
      }
      // floors still lift up
      const amb = heat.get(d.intents.find((i) => i.kind === 'Ambient')!.id)!;
      const at = (p: { x: number; y: number; z: number }) => planToThree(p.x, p.y, p.z);
      expect(heatLift(at(amb.raster.origin), at(amb.raster.uEnd), at(amb.raster.vEnd), amb.normal)[1]).toBeGreaterThan(
        0.99,
      );
    }
  });
});
