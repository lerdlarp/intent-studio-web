// The zone card's target stepper, in footcandles: the one number it shows (the average; a keep-dim zone's cap), one
// step of light per − / + press (the slider's step), and the TargetRange a new number makes, widening the other bounds
// only when they would no longer hold (as the slider's setAverage does). Also how far a zone misses. Pure.
import {
  format0_1,
  luxToFootcandles,
  targetMeets,
  type IntentEstimate,
  type IntentKind,
  type TargetRange,
} from '@intent-studio/core';
import { illuminanceValue } from '../../state/display';
import { TARGET_MAX_FC, type Units } from '../../state/store';
import { LEVEL_PRESETS, sliderRange } from './levels';

/** The number the stepper edits: a keep-dim zone's upper limit, else the average (or the only bound set). */
export function headline(t: TargetRange, kind: IntentKind): number | null {
  if (kind === 'KeepDim') return t.maximum ?? t.average;
  return t.average ?? t.minimum ?? t.maximum;
}

/** Where the stepper starts when the zone has no target yet: the kind's middle level. */
export const startLevel = (kind: IntentKind): number => LEVEL_PRESETS[kind]?.[1]?.[1] ?? 10;

/** One step of light for the kind, as the target slider moves on an arrow key (1 fc, or 0.5 fc for soft kinds). */
export const stepSize = (kind: IntentKind, value: number | null): number =>
  sliderRange(LEVEL_PRESETS[kind] ?? [], value).step;

/** The value after one − (dir −1) or + (dir 1) press, snapped to the step and kept within one step … the max. */
export function stepValue(value: number | null, dir: -1 | 1, step: number, start: number): number {
  const base = value ?? start;
  const next = Math.round((base + dir * step) / step) * step;
  return Math.min(TARGET_MAX_FC, Math.max(step, next));
}

/** The target with its headline set to `v` fc; the other bounds widen to keep min ≤ avg ≤ max. */
export function withHeadline(t: TargetRange, kind: IntentKind, v: number): TargetRange {
  const x = Math.min(TARGET_MAX_FC, Math.max(0, v));
  if (kind === 'KeepDim')
    return {
      minimum: t.minimum != null ? Math.min(t.minimum, x) : null,
      average: t.average != null ? Math.min(t.average, x) : null,
      maximum: x,
    };
  return {
    minimum: t.minimum != null ? Math.min(t.minimum, x) : null,
    average: x,
    maximum: t.maximum != null ? Math.max(t.maximum, x) : null,
  };
}

/** A typed number in the display unit (fc, or lx when metric) as footcandles; null when it is not a number ≥ 0. */
export function parseLevel(text: string, metric: boolean): number | null {
  // lux shows grouped (1,076), so a comma there groups; in fc it may be a decimal comma
  const m = /-?\d+(?:[.,]\d+)?/.exec(metric ? text.replace(/,/g, '') : text);
  const n = m ? Number(m[0].replace(',', '.')) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return metric ? luxToFootcandles(n) : n;
}

/** How a zone misses its target, in fc: short of the average (or the minimum), or over the cap; null when it meets. */
export function miss(t: TargetRange, e: IntentEstimate): { dir: 'short' | 'over'; by: number } | null {
  if (targetMeets(t, e.average, e.minimum)) return null;
  if (t.average != null && e.average < t.average * 0.9) return { dir: 'short', by: t.average - e.average };
  if (t.minimum != null && e.minimum < t.minimum * 0.98) return { dir: 'short', by: t.minimum - e.minimum };
  if (t.maximum != null && e.average > t.maximum * 1.02) return { dir: 'over', by: e.average - t.maximum };
  return null;
}

/** A level in display units without a trailing ".0" in fc ("40", "33.1"); whole lux when metric. */
export const levelText = (fc: number, units: Units): string =>
  units === 'imperial' ? format0_1(fc) : illuminanceValue(fc, units);
