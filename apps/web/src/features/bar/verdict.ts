// The bottom bar's verdict: how many accepted zones with a target meet it, plus the room's totals. Pure: the bar reads
// the store and passes plain data in. Open suggestions (a proposal still on the plan) never count. Every number is an
// estimate; nothing here is a compliance claim.
import {
  format0_1,
  formatFixed1,
  feetToMeters,
  isEmptyTarget,
  roomBounds,
  type IntentEstimate,
  type PowerSummary,
  type RoomDesign,
} from '@intent-studio/core';
import { lpd, watts } from '../../state/display';
import type { Units } from '../../state/store';
import { estimateStatus } from '../inspector/estimateStatus';

export interface RoomVerdict {
  /** Accepted zones (not open suggestions). */
  zones: number;
  /** Accepted zones with a target and an estimate that meet the target. */
  onTarget: number;
  /** Accepted zones with a target and an estimate. */
  withTarget: number;
  /** Fixtures over the accepted zones. */
  fixtures: number;
  /** Room power over the accepted zones; null while no estimate has come back. */
  watts: number | null;
  /** W/ft² over the floor; null with `watts`. */
  lpd: number | null;
}

/** Count the verdict the way the old Zones step footer did (estimateStatus over targeted, estimated zones). */
export function roomVerdict(
  design: Pick<RoomDesign, 'intents'>,
  estimates: Readonly<Record<string, IntentEstimate | undefined>>,
  power: PowerSummary | null,
): RoomVerdict {
  let zones = 0;
  let onTarget = 0;
  let withTarget = 0;
  let fixtures = 0;
  for (const i of design.intents) {
    if (i.isSuggestion) continue;
    zones++;
    fixtures += i.fixtures.length;
    const e = estimates[i.id];
    if (!e || isEmptyTarget(i.target)) continue;
    withTarget++;
    if (estimateStatus(i.target, e).status === 'Meets') onTarget++;
  }
  return {
    zones,
    onTarget,
    withTarget,
    fixtures,
    watts: power ? power.watts : null,
    lpd: power ? power.lpd : null,
  };
}

/** The room's plan size from its floor bounds: "48 × 32 ft" (or "14.6 × 9.8 m"). */
export function roomSizeText(room: RoomDesign['room'], units: Units): string {
  const b = roomBounds(room);
  const w = b.max.x - b.min.x;
  const d = b.max.y - b.min.y;
  return units === 'imperial'
    ? `${format0_1(w)} × ${format0_1(d)} ft`
    : `${formatFixed1(feetToMeters(w))} × ${formatFixed1(feetToMeters(d))} m`;
}

export interface VerdictText {
  /** ok: every targeted zone meets it; warn: a miss, or nothing to judge yet. */
  tone: 'ok' | 'warn';
  headline: string;
  /** Muted totals after the headline ("55 fixtures · 461 W · 0.30 W/ft² · estimate"); null with no zones. */
  totals: string | null;
}

export function verdictText(v: RoomVerdict, room: RoomDesign['room'], units: Units): VerdictText {
  if (v.zones === 0) return { tone: 'warn', headline: `${roomSizeText(room, units)}, no lighting yet`, totals: null };
  const parts = [`${v.fixtures} fixture${v.fixtures === 1 ? '' : 's'}`];
  if (v.watts !== null && v.lpd !== null) parts.push(watts(v.watts), lpd(v.lpd, units));
  parts.push('estimate');
  const headline =
    v.withTarget === 0
      ? 'No zone has a target yet'
      : `${v.onTarget} of ${v.withTarget} zone${v.withTarget === 1 ? '' : 's'} on target`;
  return {
    tone: v.withTarget > 0 && v.onTarget === v.withTarget ? 'ok' : 'warn',
    headline,
    totals: parts.join(' · '),
  };
}
