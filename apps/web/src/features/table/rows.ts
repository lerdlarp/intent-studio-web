// Room table rows: one per accepted zone, in design order (the order CheckStep / the room result lists zones), with
// its target, estimate, fixture type and power. Also the luminaire picker's options for one zone. Pure; display
// formatting and unit conversion happen in RoomTable.tsx. Every illuminance value is an estimate (fc).
import {
  FAMILY_IDS,
  byFamily,
  family as familyOf,
  familyFit,
  genericFor,
  isPackaged,
  productKey,
  productOf,
  zoneShape,
  type IntentEstimate,
  type IntentKind,
  type LightingIntent,
  type RoomDesign,
  type StudioProduct,
  type TargetRange,
  type TargetStatus,
  type FamilyId,
} from '@intent-studio/core';
import { estimateStatus } from '../inspector/estimateStatus';
import type { ProductOptions } from '../inspector/productOptions';
import { fixtureTypes, typeOfIntent } from '../schedule/fixtureTypes';

/** How far the estimate misses the target (fc, positive), and which way. */
export interface Miss {
  kind: 'short' | 'over';
  /** 'average' when the average misses; 'minimum' when only the point minimum does. */
  of: 'average' | 'minimum' | 'maximum';
  by: number;
}

export interface TableRow {
  intentId: string;
  label: string;
  kind: IntentKind;
  target: TargetRange;
  /** Estimated average (fc); null before the first estimate. */
  estimate: number | null;
  status: TargetStatus | null;
  statusText: string;
  miss: Miss | null;
  /** Fixture type letter (A, B, …); null for zones that place no fixtures (keep dim). */
  tag: string | null;
  /** The luminaire the zone uses now; null for keep-dim zones. */
  product: StudioProduct | null;
  /** The product's name, or the generic family's name ("6″ downlight") when it is a generic stand-in. */
  name: string;
  /** No real product chosen yet: the zone uses a generic stand-in. */
  generic: boolean;
  qty: number;
  watts: number;
}

export interface TableTotals {
  qty: number;
  watts: number;
  /** W/ft² over the floor area; 0 when the area is 0. */
  lpd: number;
}

/** A generic family's name without its lumen package: "6″ downlight · 1500 lm" → "6″ downlight". */
export function genericTypeName(p: StudioProduct): string {
  const nominal = byFamily(familyOf(p));
  const label = (nominal ?? p).label || p.catalog || 'Luminaire';
  return label.split(' · ')[0]!;
}

/** The product's display name: generic stand-ins by family, real products by label. */
export const productName = (p: StudioProduct): string =>
  p.isGeneric ? genericTypeName(p) : p.label || p.catalog || 'Luminaire';

/** Miss of an estimate against its target, per estimateStatus (the model's full target rule). */
export function missOf(target: TargetRange, e: IntentEstimate): Miss | null {
  const { status } = estimateStatus(target, e);
  if (status === 'Under') {
    if (target.average !== null && e.average < target.average * 0.9)
      return { kind: 'short', of: 'average', by: target.average - e.average };
    if (target.minimum !== null) return { kind: 'short', of: 'minimum', by: target.minimum - e.minimum };
    return null;
  }
  if (status === 'Over' && target.maximum !== null)
    return { kind: 'over', of: 'maximum', by: e.average - target.maximum };
  return null;
}

const placesFixtures = (i: LightingIntent) => i.kind !== 'KeepDim';

export function tableRows(design: RoomDesign, estimates: Readonly<Record<string, IntentEstimate>>): TableRow[] {
  const types = fixtureTypes(design);
  const rows: TableRow[] = [];
  for (const intent of design.intents) {
    if (intent.isSuggestion || !zoneShape(design, intent)) continue;
    const e = estimates[intent.id];
    const st = e ? estimateStatus(intent.target, e) : { status: null, text: 'No estimate yet' };
    const lit = placesFixtures(intent);
    const product = lit ? productOf(design.room, intent) : null;
    const watts = product ? intent.fixtures.reduce((w, f) => w + product.watts * f.output, 0) : 0;
    rows.push({
      intentId: intent.id,
      label: intent.label,
      kind: intent.kind,
      target: intent.target,
      estimate: e ? e.average : null,
      status: st.status,
      statusText: st.text,
      miss: e ? missOf(intent.target, e) : null,
      tag: lit ? (typeOfIntent(types, intent.id)?.tag ?? null) : null,
      product,
      name: product ? productName(product) : 'None, kept dim',
      generic: product?.isGeneric ?? false,
      qty: intent.fixtures.length,
      watts,
    });
  }
  return rows;
}

export function tableTotals(rows: readonly TableRow[], floorArea: number): TableTotals {
  const qty = rows.reduce((n, r) => n + r.qty, 0);
  const watts = rows.reduce((n, r) => n + r.watts, 0);
  return { qty, watts, lpd: floorArea > 0 ? watts / floorArea : 0 };
}

// ---- luminaire picker ------------------------------------------------------------------------------------------

export interface PickerOption {
  /** data-product-id: the product id, or `type:{family}` for a generic type. */
  id: string;
  /** The real product to choose; null for a generic type (the solver sizes its lumen package). */
  product: StudioProduct | null;
  /** The generic type this row switches to; null for a real product. */
  family: FamilyId | null;
  name: string;
  source: 'Project library' | 'Uploaded' | 'Generic type';
  /** The type the zone uses when nothing is chosen (its kind's default). */
  suggested: boolean;
  /** The zone uses this one now. */
  current: boolean;
}

/** A family suits a zone kind well enough to offer (the ranker's own cut-off for alternatives). */
const TYPE_FIT = 0.3;

/**
 * The picker's rows for one zone: the real project products in productOptions' ranked order (the library ranks first),
 * then one row per generic type that suits the zone (its default first, then by fit). Lumen packages are never rows of their own: a type row
 * lets the solver step through that type's packages to land on the target, and the demo catalogue's packaged products
 * count as their type. `uploaded` holds the product keys of the project's uploaded (IES library) products.
 */
export function pickerOptions(
  design: RoomDesign,
  intent: LightingIntent,
  opts: ProductOptions,
  uploaded: ReadonlySet<string>,
): PickerOption[] {
  const room = design.room;
  const current = productOf(room, intent);
  const currentIsType = current.isGeneric || isPackaged(current);
  const currentKey = currentIsType ? null : productKey(current);
  const currentFamily = currentIsType ? familyOf(current) : null;
  const def = familyOf(genericFor(intent.kind, room));
  const fit = (f: FamilyId) => familyFit(room, intent.kind, f);
  const families = FAMILY_IDS.filter((f) => f === def || f === currentFamily || fit(f) >= TYPE_FIT).sort(
    (a, b) => Number(b === def) - Number(a === def) || fit(b) - fit(a) || FAMILY_IDS.indexOf(a) - FAMILY_IDS.indexOf(b),
  );
  const out: PickerOption[] = [];
  for (const g of opts.groups) {
    if (g.label !== 'Project products') continue;
    for (const o of g.options) {
      if (isPackaged(o.product)) continue; // a lumen package of a type, not a product of its own
      out.push({
        id: o.product.productId ?? o.key,
        product: o.product,
        family: null,
        name: productName(o.product),
        source: uploaded.has(o.key) ? 'Uploaded' : 'Project library',
        suggested: false,
        current: o.key === currentKey,
      });
    }
  }
  const types: PickerOption[] = families.map((f) => ({
    id: `type:${f}`,
    product: null,
    family: f,
    name: genericTypeName(byFamily(f)!),
    source: 'Generic type',
    suggested: f === def,
    current: f === currentFamily,
  }));
  return [...out, ...types];
}

/** The picker's header type: the generic family the zone's luminaire behaves as. */
export const pickerTypeName = (design: RoomDesign, intent: LightingIntent): string =>
  genericTypeName(productOf(design.room, intent));
