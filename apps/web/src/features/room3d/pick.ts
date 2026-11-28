// Pure picking for the 3D view (no three, no DOM): a ray in plan space (feet, z up) against the zone patches and the
// wall faces, so a click selects a zone (a wall zone included) and a drag across a wall draws a wall zone. Walls hide
// what is behind them only when the ray meets them from inside the room (the camera cutaway fades the others).
import { contains, zoneShape, type P2, type RoomDesign, type StudioRoom } from '@intent-studio/core';

export interface P3 {
  x: number;
  y: number;
  z: number;
}
export interface Ray {
  origin: P3;
  dir: P3;
}

/** Where a ray meets a wall face from inside the room. */
export interface WallHit {
  wall: number;
  /** Distance along the ray. */
  t: number;
  /** Distance along the wall from its start, feet. */
  along: number;
  /** Height of the hit, feet. */
  z: number;
}

const EPS = 1e-9;

const wallTop = (room: StudioRoom, k: number): number => {
  const w = room.walls[k]!;
  return w.top > 0 ? w.top : room.ceilingHeight;
};

/**
 * The ray against the vertical plane through `from`→`to` facing `inward`: the distance along the ray and along the
 * line, or null when the ray meets it from behind (from outside the room), runs parallel, or misses the span.
 */
function hitVertical(
  ray: Ray,
  from: P2,
  to: P2,
  inward: P2,
  bottom: number,
  top: number,
): { t: number; along: number; z: number } | null {
  const denom = ray.dir.x * inward.x + ray.dir.y * inward.y;
  if (denom > -EPS) return null; // parallel, or travelling out of the room through the face
  const t = ((from.x - ray.origin.x) * inward.x + (from.y - ray.origin.y) * inward.y) / denom;
  if (t <= EPS) return null;
  const x = ray.origin.x + ray.dir.x * t;
  const y = ray.origin.y + ray.dir.y * t;
  const z = ray.origin.z + ray.dir.z * t;
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len < EPS) return null;
  const along = ((x - from.x) * (to.x - from.x) + (y - from.y) * (to.y - from.y)) / len;
  if (along < -1e-6 || along > len + 1e-6 || z < bottom - 1e-6 || z > top + 1e-6) return null;
  return { t, along, z };
}

/** The nearest wall face the ray meets from inside the room, or null. */
export function pickWall(room: StudioRoom, ray: Ray): WallHit | null {
  let best: WallHit | null = null;
  room.walls.forEach((w, k) => {
    const h = hitVertical(ray, w.start, w.end, w.inward, 0, wallTop(room, k));
    if (h && (!best || h.t < best.t)) best = { wall: k, ...h };
  });
  return best;
}

/**
 * The zone under the ray: the nearest patch it meets (a wall zone's patch on its wall, a horizontal zone's polygon at
 * its plane height), not counting anything behind a wall the ray meets from inside. Null when it meets none.
 */
export function pickZone(design: RoomDesign, ray: Ray): string | null {
  const wall = pickWall(design.room, ray);
  const limit = wall ? wall.t + 0.05 : Infinity;
  let best: { id: string; t: number } | null = null;
  for (const intent of design.intents) {
    const shape = zoneShape(design, intent);
    if (!shape) continue;
    let t: number | null = null;
    if (shape.kind === 'Vertical') {
      const h = hitVertical(ray, shape.from, shape.to, shape.inward, shape.bottom, shape.top);
      t = h ? h.t : null;
    } else if (Math.abs(ray.dir.z) > EPS && shape.polygon.length >= 3) {
      const tt = (shape.height - ray.origin.z) / ray.dir.z;
      if (tt > EPS) {
        const p = { x: ray.origin.x + ray.dir.x * tt, y: ray.origin.y + ray.dir.y * tt };
        if (contains(shape.polygon, p)) t = tt;
      }
    }
    if (t === null || t > limit) continue;
    // a wall zone wins a near tie with the floor zone under it (it sits on top, nearer the eye)
    if (!best || t < best.t - (shape.kind === 'Vertical' ? -0.05 : 0)) best = { id: intent.id, t };
  }
  return best?.id ?? null;
}

/** What a drag across one wall draws: a span along it and a band up it. */
export interface WallSpan {
  wallIndex: number;
  from: P2;
  to: P2;
  bottom: number;
  top: number;
}

/** Shortest span a wall drag makes, feet (a click makes one this wide, centred). */
export const MIN_WALL_SPAN = 4;
/** A drag this tall or less keeps the default band (2 ft up to 8 ft, or the wall top). */
export const MIN_WALL_BAND = 1;

/** The wall zone a drag from `a` to `b` (two hits on the same wall) draws, clamped to the wall. */
export function wallSpan(room: StudioRoom, wallIndex: number, a: WallHit, b: WallHit): WallSpan | null {
  const w = room.walls[wallIndex];
  if (!w) return null;
  const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
  if (len < EPS) return null;
  let u0 = Math.min(a.along, b.along);
  let u1 = Math.max(a.along, b.along);
  if (u1 - u0 < MIN_WALL_SPAN) {
    const mid = (u0 + u1) / 2;
    u0 = mid - MIN_WALL_SPAN / 2;
    u1 = mid + MIN_WALL_SPAN / 2;
  }
  const span = Math.min(u1 - u0, len);
  u0 = Math.min(Math.max(u0, 0), len - span);
  u1 = u0 + span;
  const height = wallTop(room, wallIndex);
  let bottom = Math.max(0, Math.min(a.z, b.z));
  let top = Math.min(height, Math.max(a.z, b.z));
  if (top - bottom <= MIN_WALL_BAND) {
    bottom = Math.min(2, height / 2);
    top = Math.min(8, height);
  }
  const dir = { x: (w.end.x - w.start.x) / len, y: (w.end.y - w.start.y) / len };
  const at = (u: number): P2 => ({ x: w.start.x + dir.x * u, y: w.start.y + dir.y * u });
  return { wallIndex, from: at(u0), to: at(u1), bottom, top };
}
