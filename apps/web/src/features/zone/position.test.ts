import { describe, expect, it } from 'vitest';
import { cardBesideRect, cardUnderLabel } from './position';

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
