// Where the zone cards sit on the plan, in canvas CSS px (top-left of the card). The zone card hangs under the zone's
// label and flips above it near the bottom edge; the new-zone card sits beside the drawn rectangle (right, else left,
// else above or below). Both stay inside the canvas. Pure.

const GAP = 8;
const EDGE = 8;

/** A label box by its centre (as drawPlan's PlacedLabel). */
export interface CentreBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A screen rectangle by its corners. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Size {
  w: number;
  h: number;
}
export type Placement = 'below' | 'above' | 'right' | 'left';
export interface CardPos {
  left: number;
  top: number;
  placement: Placement;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));

/** Under the label, centred on it; above when it would run off the bottom; clamped to the canvas either way. */
export function cardUnderLabel(label: CentreBox, card: Size, width: number, height: number): CardPos {
  const left = clamp(label.x - card.w / 2, EDGE, width - card.w - EDGE);
  const below = label.y + label.h / 2 + GAP;
  const above = label.y - label.h / 2 - GAP - card.h;
  if (below + card.h <= height - EDGE) return { left, top: below, placement: 'below' };
  if (above >= EDGE) return { left, top: above, placement: 'above' };
  // neither fits whole: take the roomier side, kept on the canvas
  const roomBelow = height - below;
  const roomAbove = label.y - label.h / 2;
  return roomBelow >= roomAbove
    ? { left, top: clamp(below, EDGE, height - card.h - EDGE), placement: 'below' }
    : { left, top: clamp(above, EDGE, height - card.h - EDGE), placement: 'above' };
}

/** Beside a drawn rectangle, top-aligned: right of it, else left, else above, else below (clamped to the canvas). */
export function cardBesideRect(rect: Rect, card: Size, width: number, height: number): CardPos {
  const x0 = Math.min(rect.x0, rect.x1);
  const x1 = Math.max(rect.x0, rect.x1);
  const y0 = Math.min(rect.y0, rect.y1);
  const y1 = Math.max(rect.y0, rect.y1);
  const top = clamp(y0, EDGE, height - card.h - EDGE);
  if (x1 + GAP + card.w <= width - EDGE) return { left: x1 + GAP, top, placement: 'right' };
  if (x0 - GAP - card.w >= EDGE) return { left: x0 - GAP - card.w, top, placement: 'left' };
  const left = clamp(x0, EDGE, width - card.w - EDGE);
  if (y0 - GAP - card.h >= EDGE) return { left, top: y0 - GAP - card.h, placement: 'above' };
  return { left, top: clamp(y1 + GAP, EDGE, height - card.h - EDGE), placement: 'below' };
}
