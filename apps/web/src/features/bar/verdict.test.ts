import { describe, expect, it } from 'vitest';
import { createFixture, createIntent, createRoom, type IntentEstimate, type StudioRoom } from '@intent-studio/core';
import { roomSizeText, roomVerdict, verdictText } from './verdict';

const room: StudioRoom = createRoom({
  floor: [
    [
      { x: 0, y: 0 },
      { x: 48, y: 0 },
      { x: 48, y: 32 },
      { x: 0, y: 32 },
    ],
  ],
});

const est = (average: number, minimum = average * 0.8): IntentEstimate =>
  ({ average, minimum, maximum: average * 1.3, fixtures: 0, watts: 0 }) as IntentEstimate;
const fixtures = (n: number) => Array.from({ length: n }, () => createFixture());

describe('roomVerdict', () => {
  it('counts accepted zones with a target and an estimate, skipping open suggestions', () => {
    const a = createIntent({ target: { minimum: null, average: 20, maximum: null }, fixtures: fixtures(4) });
    const b = createIntent({ target: { minimum: null, average: 40, maximum: null }, fixtures: fixtures(8) });
    const noTarget = createIntent({ fixtures: fixtures(2) });
    const noEstimate = createIntent({ target: { minimum: null, average: 10, maximum: null } });
    const suggestion = createIntent({
      isSuggestion: true,
      target: { minimum: null, average: 10, maximum: null },
      fixtures: fixtures(3),
    });
    const v = roomVerdict(
      { intents: [a, b, noTarget, noEstimate, suggestion] },
      { [a.id]: est(22), [b.id]: est(33.1), [noTarget.id]: est(5), [suggestion.id]: est(12) },
      { watts: 461, lpd: 0.3 },
    );
    expect(v).toEqual({ zones: 4, onTarget: 1, withTarget: 2, fixtures: 14, watts: 461, lpd: 0.3 });
  });

  it('has no power figures before the first estimate', () => {
    const v = roomVerdict({ intents: [] }, {}, null);
    expect(v).toEqual({ zones: 0, onTarget: 0, withTarget: 0, fixtures: 0, watts: null, lpd: null });
  });
});

describe('verdictText', () => {
  const base = { zones: 5, onTarget: 4, withTarget: 5, fixtures: 55, watts: 461, lpd: 0.3 };

  it('reads "N of M zones on target" with muted totals labelled an estimate', () => {
    expect(verdictText(base, room, 'imperial')).toEqual({
      tone: 'warn',
      headline: '4 of 5 zones on target',
      totals: '55 fixtures · 461 W · 0.30 W/ft² · estimate',
    });
  });

  it('is ok only when every targeted zone meets its target', () => {
    expect(verdictText({ ...base, onTarget: 5 }, room, 'imperial').tone).toBe('ok');
    expect(verdictText({ ...base, onTarget: 0, withTarget: 0 }, room, 'imperial')).toMatchObject({
      tone: 'warn',
      headline: 'No zone has a target yet',
    });
  });

  it('uses the singular for one zone and one fixture, and drops power until it is known', () => {
    const t = verdictText(
      { zones: 1, onTarget: 1, withTarget: 1, fixtures: 1, watts: null, lpd: null },
      room,
      'imperial',
    );
    expect(t).toEqual({ tone: 'ok', headline: '1 of 1 zone on target', totals: '1 fixture · estimate' });
  });

  it('shows the room size with no accepted zones', () => {
    const empty = { zones: 0, onTarget: 0, withTarget: 0, fixtures: 0, watts: null, lpd: null };
    expect(verdictText(empty, room, 'imperial')).toEqual({
      tone: 'warn',
      headline: '48 × 32 ft, no lighting yet',
      totals: null,
    });
  });
});

describe('roomSizeText', () => {
  it('converts only at display', () => {
    expect(roomSizeText(room, 'imperial')).toBe('48 × 32 ft');
    expect(roomSizeText(room, 'metric')).toBe('14.6 × 9.8 m');
  });
});
