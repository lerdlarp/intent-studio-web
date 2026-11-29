// Per-intent heat rasters for the 3D view: sample the intent's plane with the quick estimate (core `at`, ≤ 400
// points), then paint with core `rasterize`. Pure (no three, no DOM); callers memoize per design object.
import {
  MAX_SAMPLES,
  autoScale,
  buildSources,
  illuminance,
  isEmptyTarget,
  productOf,
  rasterize,
  samples,
  targetScale,
  zoneShape,
  type HeatPoint,
  type HeatRaster,
  type HeatScale,
  type CalcResult,
  type LightingIntent,
  type P3,
  type RoomDesign,
  type SourceSet,
} from '@intent-studio/core';
import { heatScaleOf, heatZoneOf } from '../ledger/heat';
import { anyLit } from '../plan/heat';

export interface IntentHeat {
  intentId: string;
  raster: HeatRaster;
  scale: HeatScale;
  /** The measured face's normal (plan space): the side the light falls on, so the 3D view lifts the heat toward it. */
  normal?: P3;
}

export const HEAT_PIXELS_PER_FOOT = 8;

export function intentHeat(
  design: RoomDesign,
  intent: LightingIntent,
  set: SourceSet,
  shared?: HeatScale,
): IntentHeat | null {
  if (intent.isSuggestion) return null;
  const shape = zoneShape(design, intent);
  if (!shape) return null;
  const s = samples(shape, MAX_SAMPLES);
  const points: HeatPoint[] = s.points.map((p) => ({ ...p, value: illuminance(set, p, s.normal) }));
  let outline: P3[];
  let normal: P3;
  if (shape.kind === 'Vertical') {
    const { from, to, bottom, top, inward } = shape;
    outline = [
      { x: from.x, y: from.y, z: bottom },
      { x: to.x, y: to.y, z: bottom },
      { x: to.x, y: to.y, z: top },
      { x: from.x, y: from.y, z: top },
    ];
    normal = { x: inward.x, y: inward.y, z: 0 };
  } else {
    outline = shape.polygon.map((p) => ({ x: p.x, y: p.y, z: shape.height }));
    normal = s.normal;
  }
  const scale = shared ?? (isEmptyTarget(intent.target) ? autoScale([{ points }]) : targetScale(intent.target));
  // spacing 0 → the rasterizer infers the lattice from the sample positions
  const raster = rasterize({ outline, normal, columnSpacing: 0, rowSpacing: 0, points }, scale, HEAT_PIXELS_PER_FOOT);
  return { intentId: intent.id, raster, scale, normal };
}

const scaleKey = (s?: HeatScale) => (s ? `${s.min}:${s.max}:${s.label}` : '');

const cache = new WeakMap<RoomDesign, { key: string; map: Map<string, IntentHeat> }>();

/**
 * Heat for every accepted intent with fixtures; memoized per design object (the store never mutates a design) and
 * scale. Pass the room scale (plan `roomHeatScale`) so 3D colours match the plan; without it each zone uses its own.
 */
export function designHeat(design: RoomDesign, scale?: HeatScale): Map<string, IntentHeat> {
  const key = scaleKey(scale);
  const hit = cache.get(design);
  if (hit && hit.key === key) return hit.map;
  const out = new Map<string, IntentHeat>();
  if (!anyLit(design)) {
    cache.set(design, { key, map: out });
    return out;
  }
  const set = buildSources(design, productOf);
  for (const i of design.intents) {
    const h = intentHeat(design, i, set, scale);
    if (h) out.set(i.id, h);
  }
  cache.set(design, { key, map: out });
  return out;
}

const calcCache = new WeakMap<CalcResult, { key: string; map: Map<string, IntentHeat> }>();

/** Heat textures from a full calculation's intent-zone grids (surfaces left out); memoized per result object and scale. */
export function calcDesignHeat(result: CalcResult, shared?: HeatScale): Map<string, IntentHeat> {
  const key = scaleKey(shared);
  const hit = calcCache.get(result);
  if (hit && hit.key === key) return hit.map;
  const out = new Map<string, IntentHeat>();
  for (const g of result.zones) {
    if (g.zoneId.startsWith('surface:') || g.points.length === 0) continue;
    const scale = shared ?? heatScaleOf(g);
    const zone = heatZoneOf(g);
    out.set(g.zoneId, {
      intentId: g.zoneId,
      raster: rasterize(zone, scale, HEAT_PIXELS_PER_FOOT),
      scale,
      normal: zone.normal,
    });
  }
  calcCache.set(result, { key, map: out });
  return out;
}
