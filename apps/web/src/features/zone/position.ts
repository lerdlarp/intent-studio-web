// Where the zone cards sit on the plan, in canvas CSS px (top-left of the card). The zone card sits beside its zone
// where it covers the least of the zone, the luminaires and the other zones (cardNearZone), falling back to under the
// label (cardUnderLabel); the new-zone card sits beside the drawn rectangle (right, else left, else above or below).
// All stay inside the canvas. Pure.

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

const overlapArea = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * The zone card beside its zone: of the spots right of, left of, below and above the zone, and under and above the
 * label, the one that covers the least of the zone, of `avoid` (each overlap times its weight) and never the label
 * itself; ties go to the spot nearest the label. With no zone extent it is cardUnderLabel.
 */
export function cardNearZone(
  label: CentreBox,
  zone: Rect | null,
  avoid: readonly { rect: Rect; weight: number }[],
  card: Size,
  width: number,
  height: number,
): CardPos {
  const under = cardUnderLabel(label, card, width, height);
  if (!zone) return under;
  const x0 = Math.min(zone.x0, zone.x1);
  const x1 = Math.max(zone.x0, zone.x1);
  const y0 = Math.min(zone.y0, zone.y1);
  const y1 = Math.max(zone.y0, zone.y1);
  const cx = clamp(label.x - card.w / 2, EDGE, width - card.w - EDGE);
  const cy = clamp(label.y - card.h / 2, EDGE, height - card.h - EDGE);
  const onCanvasX = (l: number) => clamp(l, EDGE, width - card.w - EDGE);
  const onCanvasY = (t: number) => clamp(t, EDGE, height - card.h - EDGE);
  const spots: CardPos[] = [
    { left: onCanvasX(x1 + GAP), top: cy, placement: 'right' },
    { left: onCanvasX(x0 - GAP - card.w), top: cy, placement: 'left' },
    { left: cx, top: onCanvasY(y1 + GAP), placement: 'below' },
    { left: cx, top: onCanvasY(y0 - GAP - card.h), placement: 'above' },
    under,
    {
      left: under.left,
      top: onCanvasY(label.y - label.h / 2 - GAP - card.h),
      placement: 'above',
    },
  ];
  const own = { x0, y0, x1, y1 };
  const lab = {
    x0: label.x - label.w / 2,
    y0: label.y - label.h / 2,
    x1: label.x + label.w / 2,
    y1: label.y + label.h / 2,
  };
  let best: { pos: CardPos; cost: number; dist: number } | null = null;
  for (const pos of spots) {
    const r = { x0: pos.left, y0: pos.top, x1: pos.left + card.w, y1: pos.top + card.h };
    const cost =
      overlapArea(r, own) +
      avoid.reduce((t, a) => t + a.weight * overlapArea(r, a.rect), 0) +
      1e6 * overlapArea(r, lab);
    const dist = Math.hypot(pos.left + card.w / 2 - label.x, pos.top + card.h / 2 - label.y);
    if (!best || cost < best.cost - 1e-6 || (Math.abs(cost - best.cost) <= 1e-6 && dist < best.dist)) {
      best = { pos, cost, dist };
    }
  }
  return best!.pos;
}
