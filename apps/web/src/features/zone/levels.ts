// Target level helpers shared by the zone card's stepper and the legacy Zones step slider: per-kind presets in
// footcandles, the nearest level word, and the slider's span and step (its "one step of light"). Pure.
import type { IntentKind } from '@intent-studio/core';

/** Average-level presets per kind, in footcandles (targets for the estimate, not recommendations). Every kind uses
 * the same three words, so the slider caption always reads soft, comfortable or bright. */
export const LEVEL_PRESETS: Readonly<Partial<Record<IntentKind, readonly [string, number][]>>> = {
  Task: [
    ['Soft', 20],
    ['Comfortable', 30],
    ['Bright', 50],
  ],
  Ambient: [
    ['Soft', 10],
    ['Comfortable', 20],
    ['Bright', 30],
  ],
  WallWash: [
    ['Soft', 10],
    ['Comfortable', 20],
    ['Bright', 30],
  ],
  Accent: [
    ['Soft', 30],
    ['Comfortable', 60],
    ['Bright', 100],
  ],
  FeaturePendant: [
    ['Soft', 10],
    ['Comfortable', 20],
    ['Bright', 30],
  ],
  CeilingGlow: [
    ['Soft', 5],
    ['Comfortable', 10],
    ['Bright', 20],
  ],
  Path: [
    ['Soft', 1],
    ['Comfortable', 2],
    ['Bright', 5],
  ],
};

/** The preset word nearest a level (by ratio), e.g. 24 fc on an Ambient zone reads "Comfortable". */
export function levelWord(presets: readonly (readonly [string, number])[], fc: number): string | null {
  let best: string | null = null;
  let dist = Infinity;
  for (const [name, v] of presets) {
    const d = Math.abs(Math.log(Math.max(fc, 1e-3) / v));
    if (d < dist) [best, dist] = [name, d];
  }
  return best;
}

/** The slider's span for a kind: half the softest preset to 1.5× the brightest (0–200 fc), widened to the target. */
export function sliderRange(
  presets: readonly (readonly [string, number])[],
  average: number | null,
): { min: number; max: number; step: number } {
  const lo = presets[0]?.[1] ?? 10;
  const hi = presets[presets.length - 1]?.[1] ?? 30;
  const step = lo < 5 ? 0.5 : 1;
  const snap = (v: number) => Math.round(v / step) * step;
  let min = Math.max(step, snap(lo / 2));
  let max = Math.min(200, snap(hi * 1.5));
  if (average != null) [min, max] = [Math.min(min, average), Math.max(max, average)];
  return { min, max, step };
}

/** Light reads on a ratio scale, so the slider is logarithmic: equal travel is an equal ratio, and the presets spread
 * out instead of bunching at the soft end. `at` maps footcandles to 0–1; `value` maps back, snapped to the step. */
export function sliderScale(min: number, max: number, step: number) {
  const span = Math.log(max / min);
  const at = (v: number) => Math.min(1, Math.max(0, Math.log(Math.max(v, min) / min) / span));
  const value = (t: number) => Math.min(max, Math.max(min, Math.round((min * Math.exp(span * t)) / step) * step));
  return { at, value };
}
