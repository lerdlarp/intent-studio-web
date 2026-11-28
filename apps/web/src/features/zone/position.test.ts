import { describe, expect, it } from 'vitest';
import { cardBesideRect, cardNearZone, cardUnderLabel } from './position';

// The zone card hangs under its zone's label; the new-zone card sits beside the drawn rectangle. Both stay on the plan.
describe('zone card position', () => {
  const card = { w: 200, h: 120 };
  const label = (x: number, y: number) => ({ x, y, w: 100, h: 18 });

  it('sits under the label, centred on it', () => {
    expect(cardUnderLabel(label(300, 200), card, 1000, 600)).toEqual({ left: 200, top: 217, placement: 'below' });
  });

  it('flips above the label near the bottom edge', () => {
    expect(cardUnderLabel(label(300, 520), card, 1000, 600)).toEqual({ left: 200, top: 383, placement: 'above' });
  });

  it('stays inside the canvas sideways', () => {
    expect(cardUnderLabel(label(20, 200), card, 1000, 600).left).toBe(8);
    expect(cardUnderLabel(label(990, 200), card, 1000, 600).left).toBe(792);
  });

  it('takes the roomier side, clamped, when neither fits whole', () => {
    expect(cardUnderLabel(label(300, 60), card, 1000, 150)).toEqual({ left: 200, top: 22, placement: 'below' });
    expect(cardUnderLabel(label(300, 100), card, 1000, 150)).toEqual({ left: 200, top: 8, placement: 'above' });
  });
});

describe('new zone card position', () => {
  const card = { w: 240, h: 160 };

  it('sits right of the drawn rectangle, top-aligned', () => {
    expect(cardBesideRect({ x0: 100, y0: 200, x1: 300, y1: 320 }, card, 1000, 600)).toEqual({
      left: 308,
      top: 200,
      placement: 'right',
    });
  });

  it('accepts the corners in any order', () => {
    expect(cardBesideRect({ x0: 300, y0: 320, x1: 100, y1: 200 }, card, 1000, 600).left).toBe(308);
  });

  it('flips left near the right edge', () => {
    expect(cardBesideRect({ x0: 600, y0: 200, x1: 900, y1: 320 }, card, 1000, 600)).toEqual({
      left: 352,
      top: 200,
      placement: 'left',
    });
  });

  it('goes above, then below, when neither side fits', () => {
    expect(cardBesideRect({ x0: 50, y0: 300, x1: 950, y1: 400 }, card, 1000, 600)).toEqual({
      left: 50,
      top: 132,
      placement: 'above',
    });
    expect(cardBesideRect({ x0: 50, y0: 50, x1: 950, y1: 100 }, card, 1000, 600)).toEqual({
      left: 50,
      top: 108,
      placement: 'below',
    });
  });

  it('keeps the card on the canvas vertically', () => {
    expect(cardBesideRect({ x0: 100, y0: 550, x1: 200, y1: 590 }, card, 1000, 600).top).toBe(432);
  });
});

describe('zone card beside its zone', () => {
  const card = { w: 200, h: 120 };
  const label = { x: 300, y: 200, w: 100, h: 18 };
  const zone = { x0: 220, y0: 150, x1: 380, y1: 320 };

  it('sits beside the zone instead of over it, on the free side nearest the label', () => {
    const pos = cardNearZone(label, zone, [], card, 1000, 600);
    expect(pos).toEqual({ left: 200, top: 22, placement: 'above' });
    expect(pos.top + card.h).toBeLessThanOrEqual(zone.y0);
    // with no room above, it goes to the side
    const low = { ...zone, y0: 60 };
    const side = cardNearZone({ ...label, y: 100 }, low, [], card, 1000, 600);
    expect(side.left >= low.x1 || side.left + card.w <= low.x0).toBe(true);
  });

  it('takes another side when luminaires sit on the first', () => {
    const lights = [
      { rect: { x0: 0, y0: 0, x1: 1000, y1: 148 }, weight: 3 },
      { rect: { x0: 0, y0: 322, x1: 1000, y1: 600 }, weight: 3 },
      { rect: { x0: 390, y0: 100, x1: 700, y1: 400 }, weight: 3 },
    ];
    const pos = cardNearZone(label, zone, lights, card, 1000, 600);
    expect(pos.placement).toBe('left');
    expect(pos.left + card.w).toBeLessThanOrEqual(zone.x0);
  });

  it('never covers the label, and falls back to under the label with no zone', () => {
    // a zone filling the canvas: every spot covers it, none may cover the label
    const pos = cardNearZone(label, { x0: 0, y0: 0, x1: 1000, y1: 600 }, [], card, 1000, 600);
    const r = { x0: pos.left, y0: pos.top, x1: pos.left + card.w, y1: pos.top + card.h };
    const clear =
      r.x1 <= label.x - label.w / 2 || r.x0 >= label.x + label.w / 2 || r.y1 <= label.y - 9 || r.y0 >= label.y + 9;
    expect(clear).toBe(true);
    expect(cardNearZone(label, null, [], card, 1000, 600)).toEqual(cardUnderLabel(label, card, 1000, 600));
  });
});
