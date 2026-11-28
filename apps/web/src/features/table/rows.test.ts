import { describe, expect, it } from 'vitest';
import {
  createProduct,
  floorArea,
  genericFor,
  isPackaged,
  office,
  packages,
  productKey,
  productOf,
  seed,
  solveAll,
  targetRange,
  type IntentEstimate,
  type LightingIntent,
  type RoomDesign,
} from '@intent-studio/core';
import { productOptions } from '../inspector/productOptions';
import { fixtureTypes, typeOfIntent } from '../schedule/fixtureTypes';
import { genericTypeName, missOf, pickerOptions, productName, tableRows, tableTotals } from './rows';

function solvedOffice(): RoomDesign {
  const room = office();
  const d: RoomDesign = {
    room,
    intents: seed(room).map((i) => ({ ...i, isSuggestion: false })),
    removedExisting: [],
    calculation: null,
    revision: 0,
  };
  solveAll(d);
  return d;
}

const est = (average: number, minimum = average * 0.7): IntentEstimate => ({
  average,
  minimum,
  maximum: average * 1.3,
  fixtures: 0,
  watts: 0,
});

const chosen = (i: LightingIntent, product = createProduct()): LightingIntent => ({
  ...i,
  product: { product, agentPicked: false, reason: '', alternatives: [] },
});

const real = createProduct({
  productId: '11111111-2222-4333-8444-555555555555',
  label: 'DL6 High Output 2000',
  family: 'downlight',
  lumens: 2000,
  watts: 18,
  isRound: true,
  beamAngle: 60,
});

describe('tableRows', () => {
  it('one row per accepted zone, in design order; suggestions are left out', () => {
    const d = solvedOffice();
    d.intents[1] = { ...d.intents[1]!, isSuggestion: true };
    const rows = tableRows(d, {});
    expect(rows.map((r) => r.intentId)).toEqual(d.intents.filter((i) => !i.isSuggestion).map((i) => i.id));
  });

  it('carries the fixture type letter, qty and watts of each zone', () => {
    const d = solvedOffice();
    const types = fixtureTypes(d);
    for (const r of tableRows(d, {})) {
      const i = d.intents.find((x) => x.id === r.intentId)!;
      expect(r.qty).toBe(i.fixtures.length);
      if (i.kind === 'KeepDim') {
        expect(r.tag).toBeNull();
        expect(r.product).toBeNull();
        expect(r.watts).toBe(0);
      } else {
        expect(r.tag).toBe(typeOfIntent(types, i.id)!.tag);
        expect(r.watts).toBeCloseTo(i.fixtures.length * productOf(d.room, i).watts);
      }
    }
  });

  it('a generic stand-in is named by its family and flagged generic; a chosen product is not', () => {
    const d = solvedOffice();
    const k = d.intents.findIndex((i) => i.kind !== 'KeepDim');
    const before = tableRows(d, {}).find((r) => r.intentId === d.intents[k]!.id)!;
    expect(before.generic).toBe(true);
    expect(before.name).not.toMatch(/ lm$/);
    expect(before.name).toBe(genericTypeName(productOf(d.room, d.intents[k]!)));
    d.intents[k] = chosen(d.intents[k]!, real);
    const after = tableRows(d, {}).find((r) => r.intentId === d.intents[k]!.id)!;
    expect(after.generic).toBe(false);
    expect(after.name).toBe('DL6 High Output 2000');
  });

  it('estimate, status and short-by come from the zone estimate', () => {
    const d = solvedOffice();
    const i = d.intents[0]!;
    i.target = targetRange(null, 40, null);
    const under = tableRows(d, { [i.id]: est(33.1) })[0]!;
    expect(under.estimate).toBe(33.1);
    expect(under.status).toBe('Under');
    expect(under.miss?.kind).toBe('short');
    expect(under.miss?.of).toBe('average');
    expect(under.miss!.by).toBeCloseTo(6.9);
    const ok = tableRows(d, { [i.id]: est(41.2) })[0]!;
    expect(ok.status).toBe('Meets');
    expect(ok.miss).toBeNull();
    const none = tableRows(d, {})[0]!;
    expect(none.estimate).toBeNull();
    expect(none.status).toBeNull();
    expect(none.miss).toBeNull();
  });
});

describe('missOf', () => {
  it('average within 10% is on target (no miss)', () => {
    expect(missOf(targetRange(null, 40, null), est(36.5))).toBeNull();
  });
  it('a minimum miss with the average on target reports the minimum shortfall', () => {
    const m = missOf(targetRange(10, 20, null), est(25, 6))!;
    expect(m).toEqual({ kind: 'short', of: 'minimum', by: 4 });
  });
  it('above the ceiling reports how far over', () => {
    const m = missOf(targetRange(null, null, 10), est(15))!;
    expect(m.kind).toBe('over');
    expect(m.by).toBeCloseTo(5);
  });
  it('no target, no miss', () => {
    expect(missOf(targetRange(null, null, null), est(5))).toBeNull();
  });
});

describe('tableTotals', () => {
  it('sums qty and watts; W/ft² over the floor area', () => {
    const d = solvedOffice();
    const rows = tableRows(d, {});
    const t = tableTotals(rows, floorArea(d.room));
    expect(t.qty).toBe(d.intents.reduce((n, i) => n + i.fixtures.length, 0));
    expect(t.watts).toBeCloseTo(rows.reduce((n, r) => n + r.watts, 0));
    expect(t.lpd).toBeCloseTo(t.watts / floorArea(d.room));
  });
  it('zero area gives zero W/ft²', () => {
    expect(tableTotals([], 0)).toEqual({ qty: 0, watts: 0, lpd: 0 });
  });
});

describe('pickerOptions', () => {
  const d = solvedOffice();
  const i = d.intents.find((x) => x.kind === 'Ambient')!;

  it('real products first, then one row per generic type (never one per lumen package), the default type first', () => {
    const opts = productOptions(d.room, i, [real]);
    const rows = pickerOptions(d, i, opts, new Set([productKey(real)]));
    const types = rows.filter((r) => r.family !== null);
    expect(types[0]).toMatchObject({ id: `type:${genericFor(i.kind, d.room).family}`, suggested: true, product: null });
    expect(types[0]!.name).toBe(genericTypeName(genericFor(i.kind, d.room)));
    expect(new Set(types.map((r) => r.family)).size).toBe(types.length);
    expect(types.length).toBeGreaterThan(1);
    for (const r of types) expect(r.name).not.toMatch(/lm/);
    // the demo catalogue's packaged products are their type's packages, not rows; a real product keeps its row
    const products = rows.filter((r) => r.family === null);
    expect(products.map((r) => r.id)).toEqual([real.productId]);
    expect(rows.indexOf(products[0]!)).toBe(0);
    expect(rows.every((r) => !r.product || !isPackaged(r.product))).toBe(true);
    // the demo catalogue alone gives types only
    expect(pickerOptions(d, i, productOptions(d.room, i), new Set()).every((r) => r.family !== null)).toBe(true);
  });

  it('uploaded products are marked Uploaded, the rest Project library', () => {
    const opts = productOptions(d.room, i, [real]);
    const rows = pickerOptions(d, i, opts, new Set([productKey(real)]));
    const up = rows.find((r) => r.id === real.productId);
    if (up) expect(up.source).toBe('Uploaded');
    for (const r of rows) if (r.product && r.id !== real.productId) expect(r.source).toBe('Project library');
    for (const r of rows) if (r.family) expect(r.source).toBe('Generic type');
  });

  it('checks the type in use, a packaged pick counting as its type, and a real product when one is chosen', () => {
    const generic = pickerOptions(d, i, productOptions(d.room, i, [real]), new Set());
    expect(generic.filter((r) => r.current).map((r) => r.id)).toEqual([`type:${genericFor(i.kind, d.room).family}`]);
    const troffer = packages('troffer')[2]!;
    const typed = { ...i, product: { product: troffer, agentPicked: true, reason: '', alternatives: [] } };
    expect(
      pickerOptions(d, typed, productOptions(d.room, typed), new Set())
        .filter((r) => r.current)
        .map((r) => r.id),
    ).toEqual(['type:troffer']);
    const withReal = chosen(i, real);
    const rows = pickerOptions(d, withReal, productOptions(d.room, withReal, [real]), new Set());
    expect(rows.filter((r) => r.current).map((r) => r.id)).toEqual([real.productId]);
    expect(rows.find((r) => r.current)!.name).toBe(productName(real));
  });
});
