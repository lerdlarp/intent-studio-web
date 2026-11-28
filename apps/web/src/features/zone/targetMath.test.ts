import { describe, expect, it } from 'vitest';
import { targetRange } from '@intent-studio/core';
import { headline, levelText, miss, parseLevel, startLevel, stepSize, stepValue, withHeadline } from './targetMath';

const est = (average: number, minimum: number) => ({
  average,
  minimum,
  maximum: average * 1.5,
  fixtures: 4,
  watts: 40,
});

// The zone card's target stepper keeps the range semantics of the old slider: it edits the average (a keep-dim zone's
// cap), and the other bounds only move when they would no longer hold.
describe('target stepper', () => {
  it('shows the average, or a keep-dim cap', () => {
    expect(headline(targetRange(25, 40, 60), 'Task')).toBe(40);
    expect(headline(targetRange(25, null, 60), 'Task')).toBe(25);
    expect(headline(targetRange(null, null, 5), 'KeepDim')).toBe(5);
    expect(headline(targetRange(null, null, null), 'Ambient')).toBeNull();
  });

  it('steps one step of light: 1 fc, or 0.5 fc for path-level kinds', () => {
    expect(stepSize('Task', 40)).toBe(1);
    expect(stepSize('Path', 3)).toBe(0.5);
    expect(stepValue(40, 1, 1, 30)).toBe(41);
    expect(stepValue(40, -1, 1, 30)).toBe(39);
    expect(stepValue(3, -1, 0.5, 2)).toBe(2.5);
    expect(stepValue(33.3, 1, 1, 30)).toBe(34);
  });

  it('starts from the kind’s middle level with no target, and stays within one step … 200 fc', () => {
    expect(startLevel('Task')).toBe(30);
    expect(startLevel('KeepDim')).toBe(10);
    expect(stepValue(null, 1, 1, startLevel('Task'))).toBe(31);
    expect(stepValue(1, -1, 1, 30)).toBe(1);
    expect(stepValue(200, 1, 1, 30)).toBe(200);
  });

  it('sets the average and widens the bounds only when needed', () => {
    expect(withHeadline(targetRange(25, 40, 60), 'Task', 45)).toEqual(targetRange(25, 45, 60));
    expect(withHeadline(targetRange(25, 40, 60), 'Task', 70)).toEqual(targetRange(25, 70, 70));
    expect(withHeadline(targetRange(25, 40, 60), 'Task', 20)).toEqual(targetRange(20, 20, 60));
    expect(withHeadline(targetRange(null, null, null), 'Ambient', 15)).toEqual(targetRange(null, 15, null));
    expect(withHeadline(targetRange(null, 10, 20), 'Ambient', 500)).toEqual(targetRange(null, 200, 200));
  });

  it('sets a keep-dim cap, pulling a higher average or minimum down to it', () => {
    expect(withHeadline(targetRange(null, null, 5), 'KeepDim', 3)).toEqual(targetRange(null, null, 3));
    expect(withHeadline(targetRange(2, 4, 5), 'KeepDim', 3)).toEqual(targetRange(2, 3, 3));
  });

  it('reads typed numbers in the display unit', () => {
    expect(parseLevel('40', false)).toBe(40);
    expect(parseLevel(' 32.5 fc', false)).toBe(32.5);
    expect(parseLevel('12,5', false)).toBe(12.5);
    expect(parseLevel('538.195', true)).toBeCloseTo(50, 3);
    expect(parseLevel('1,076 lx', true)).toBeCloseTo(99.96, 2);
    expect(parseLevel('', false)).toBeNull();
    expect(parseLevel('abc', false)).toBeNull();
    expect(parseLevel('-3', false)).toBeNull();
  });
});

describe('miss', () => {
  it('is null when the estimate meets the target', () => {
    expect(miss(targetRange(25, 40, 60), est(38, 30))).toBeNull();
  });
  it('is short of the average first, then of the minimum', () => {
    expect(miss(targetRange(25, 40, 60), est(33.1, 28))).toEqual({ dir: 'short', by: expect.closeTo(6.9, 6) });
    expect(miss(targetRange(25, 40, 60), est(40, 20))).toEqual({ dir: 'short', by: 5 });
  });
  it('is over a cap', () => {
    expect(miss(targetRange(null, null, 5), est(8, 2))).toEqual({ dir: 'over', by: 3 });
  });
});

describe('levelText', () => {
  it('drops a trailing .0 in fc and shows whole lux', () => {
    expect(levelText(40, 'imperial')).toBe('40');
    expect(levelText(33.14, 'imperial')).toBe('33.1');
    expect(levelText(10, 'metric')).toBe('108');
  });
});
