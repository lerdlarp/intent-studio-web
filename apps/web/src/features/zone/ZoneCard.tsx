// The selected zone's card (v2): a small popover under the zone's label on the plan. Name and kind, the target as a
// number stepper, the estimate (status-coloured when it misses), the luminaire on one line, and when the zone misses,
// how far plus one fix. A proposed zone (open suggestion) shows the same facts read-only with Add zone / Dismiss.
// Escape closes it; Delete / Backspace removes the zone (the store's toast offers Undo). Every illuminance number is
// labelled an estimate.
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  formatGrouped,
  intentInkColor,
  intentInkName,
  isPackaged,
  productInProject,
  productKey,
  productOf,
  type LightingIntent,
  type StudioRoom,
} from '@intent-studio/core';
import { studio, useStudio } from '../../state/instance';
import { illuminanceUnit } from '../../state/display';
import { productCatalog, type Units } from '../../state/store';
import { pickerOptions } from '../table/rows';
import { productOptions } from '../inspector/productOptions';
import { zoneFixes } from './fixes';
import type { PlacedLabel, SelectedLabel } from '../plan/draw';
import { cardNearZone, type CardPos } from './position';
import { headline, levelText, miss, parseLevel, startLevel, stepSize, stepValue, withHeadline } from './targetMath';
import './zone.css';

// Legacy (v1 Zones step) parts, re-exported so features/steps keeps compiling until the integrator removes both.

const isTextField = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** "8 × 6″ downlight, generic": the count and the luminaire, flagged generic until it is a real product. */
export function luminaireLine(room: StudioRoom, intent: LightingIntent): string {
  const p = productOf(room, intent);
  const n = intent.fixtures.length;
  const generic = p.isGeneric || !productInProject(p);
  return `${n > 0 ? `${n} × ` : ''}${p.label}${generic ? ', generic' : ''}`;
}

export function ZoneCard({
  label,
  width,
  height,
  onClose,
}: {
  /**
   * Where the zone's label was drawn (canvas CSS px), with the zone's extent and what to keep clear of when the plan
   * gives them; null docks the card at the bottom of the plan.
   */
  label: PlacedLabel | SelectedLabel | null;
  width: number;
  height: number;
  /** Called after the card closes or the zone goes, so the plan can take focus back. */
  onClose?: () => void;
}) {
  const design = useStudio((s) => s.design);
  const id = useStudio((s) => s.selectedIntentId);
  const estimate = useStudio((s) => (id ? s.estimates[id] : undefined));
  const units = useStudio((s) => s.units);
  const project = useStudio((s) => s.project);
  const projectProducts = useStudio((s) => s.projectProducts);
  const intent = design?.intents.find((i) => i.id === id);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CardPos | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !label) return;
    const near = 'zone' in label ? label : null;
    const next = cardNearZone(
      label,
      near?.zone ?? null,
      near?.avoid ?? [],
      { w: el.offsetWidth, h: el.offsetHeight },
      width,
      height,
    );
    setPos((p) => (p && p.left === next.left && p.top === next.top && p.placement === next.placement ? p : next));
  });

  const catalog = useMemo(() => productCatalog({ project, projectProducts }), [project, projectProducts]);
  const room = design?.room;
  const options = useMemo(
    () => (room && intent && !intent.isSuggestion ? productOptions(room, intent, catalog) : null),
    [room, intent, catalog],
  );
  const fixes = useMemo(() => {
    if (!room || !intent || !options || !estimate) return [];
    return zoneFixes(intent, estimate, options, productOf(room, intent));
  }, [room, intent, estimate, options]);
  const types = useMemo(() => {
    if (!design || !intent || !options) return [];
    return pickerOptions(design, intent, options, new Set(projectProducts.map(productKey)));
  }, [design, intent, options, projectProducts]);

  if (!design || !room || !intent) return null;
  const { accept, dismiss, removeIntent, select, setBehavior, setProduct } = studio.getState();
  const suggestion = intent.isSuggestion;
  const keepDim = intent.kind === 'KeepDim';
  const unit = illuminanceUnit(units);
  const off = estimate ? miss(intent.target, estimate) : null;
  const fix = fixes[0];

  const close = () => {
    select(null);
    onClose?.();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isTextField(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      if (suggestion) dismiss(intent.id);
      else removeIntent(intent.id);
      onClose?.();
    }
  };

  return (
    <div
      ref={ref}
      className={`zone-card${label ? '' : ' docked'}${suggestion ? ' is-proposed' : ''}`}
      role="group"
      aria-label={`${suggestion ? 'Proposed zone' : 'Zone'} ${intent.label}`}
      data-testid="zone-card"
      data-intent-id={intent.id}
      data-placement={pos?.placement}
      style={label ? (pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }) : undefined}
      onKeyDown={onKeyDown}
    >
      <header className="zone-card-head">
        <span className="kind-dot" style={{ background: intentInkColor(intent.kind) }} aria-hidden="true" />
        <strong className="zone-card-name">{intent.label}</strong>
        <span className="muted">
          {suggestion ? 'Proposed · ' : ''}
          {intentInkName(intent.kind)}
        </span>
      </header>

      <dl className="zone-card-rows">
        <div className="zone-card-row">
          <dt>{keepDim ? 'Keep below' : 'Target'}</dt>
          <dd>
            {suggestion ? (
              <span className="zone-card-value">{targetShown(intent, units)}</span>
            ) : (
              <TargetStepper intent={intent} units={units} />
            )}
          </dd>
        </div>
        <div className="zone-card-row">
          <dt>Estimate</dt>
          <dd
            data-testid="zone-estimate"
            className={`zone-card-estimate${off ? (off.dir === 'short' ? ' is-under' : ' is-over') : ''}${estimate ? '' : ' is-pending'}`}
          >
            {/* a proposed zone has no fixtures yet, so nothing estimates it until it is added */}
            {estimate ? `${levelText(estimate.average, units)} ${unit}` : suggestion ? 'Once added' : 'Estimating…'}
            {estimate && (
              <span className="sr-only">
                {' '}
                estimated average{off ? `, ${off.dir === 'short' ? 'under' : 'over'} target` : ''}
              </span>
            )}
          </dd>
        </div>
        {!keepDim && (
          <div className="zone-card-row">
            <dt>Luminaire</dt>
            <dd className="zone-card-lum">
              {suggestion || types.length === 0 ? (
                luminaireLine(room, intent)
              ) : (
                <LuminaireType intentId={intent.id} room={room} intent={intent} options={types} />
              )}
            </dd>
          </div>
        )}
      </dl>

      {suggestion ? (
        <footer className="zone-card-foot">
          <button type="button" onClick={() => dismiss(intent.id)} data-testid="zone-dismiss">
            Dismiss
          </button>
          <button type="button" className="primary" onClick={() => accept(intent.id)} data-testid="zone-add">
            Add zone
          </button>
        </footer>
      ) : (
        off && (
          <footer className="zone-card-foot">
            <span className={off.dir === 'short' ? 'is-under' : 'is-over'} data-testid="zone-miss">
              {off.dir === 'short' ? 'Short' : 'Over'} by {levelText(off.by, units)} {unit}
            </span>
            {fix && (
              <button
                type="button"
                className="primary"
                data-testid="zone-fix"
                onClick={() =>
                  fix.kind === 'quantity'
                    ? setBehavior(intent.id, { quantity: fix.quantity })
                    : setProduct(intent.id, fix.product)
                }
              >
                {fix.label}
              </button>
            )}
          </footer>
        )
      )}
    </div>
  );
}

/** "8 × [6″ downlight ▾] 1,500 lm": the count, a one-click switch between the zone's types, and the package in use. */
function LuminaireType({
  intentId,
  room,
  intent,
  options,
}: {
  intentId: string;
  room: StudioRoom;
  intent: LightingIntent;
  options: ReturnType<typeof pickerOptions>;
}) {
  const p = productOf(room, intent);
  const n = intent.fixtures.length;
  const current = options.find((o) => o.current);
  const isType = p.isGeneric || isPackaged(p);
  return (
    <span className="zone-card-type">
      {n > 0 && <span>{n} ×</span>}
      {n > 0 && ' '}
      <select
        aria-label="Luminaire type"
        data-testid="zone-luminaire-type"
        value={current?.id ?? ''}
        onChange={(e) => {
          const o = options.find((x) => x.id === e.target.value);
          if (!o || o.current) return;
          const s = studio.getState();
          if (o.family) s.setProductType(intentId, o.family);
          else s.setProduct(intentId, o.product);
        }}
      >
        {!current && <option value="">{p.label}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
            {o.suggested ? ' (suggested)' : ''}
          </option>
        ))}
      </select>
      {isType && p.lumens > 0 && <span className="muted">{formatGrouped(p.lumens)} lm</span>}
    </span>
  );
}

function targetShown(intent: LightingIntent, units: Units): string {
  const v = headline(intent.target, intent.kind);
  return v == null ? 'Not set' : `${levelText(v, units)} ${illuminanceUnit(units)}`;
}

/** − [ 40 ] fc +: one step of light per press; a typed number commits on Enter or blur (Escape reverts it). */
function TargetStepper({ intent, units }: { intent: LightingIntent; units: Units }) {
  const kind = intent.kind;
  const value = headline(intent.target, kind);
  const [text, setText] = useState<string | null>(null);
  const unit = illuminanceUnit(units);
  const commit = (fc: number) => studio.getState().setTarget(intent.id, withHeadline(intent.target, kind, fc));
  const commitText = () => {
    if (text === null) return;
    setText(null);
    const fc = parseLevel(text, units === 'metric');
    if (fc !== null && fc !== value) commit(fc);
  };
  const step = (dir: -1 | 1) => {
    setText(null);
    commit(stepValue(value, dir, stepSize(kind, value), startLevel(kind)));
  };
  const what = kind === 'KeepDim' ? 'upper limit' : 'average target';
  return (
    <span className="target-stepper" role="group" aria-label={`Target, ${unit}`}>
      <button
        type="button"
        aria-label={`Lower the ${what}`}
        data-testid="zone-target-minus"
        disabled={value !== null && value <= stepSize(kind, value)}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${kind === 'KeepDim' ? 'Upper limit' : 'Average target'} in ${unit}`}
        data-testid="zone-target-input"
        value={text ?? (value === null ? '' : levelText(value, units))}
        placeholder="–"
        size={4}
        onChange={(e) => setText(e.target.value)}
        onBlur={commitText}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitText();
          } else if (e.key === 'Escape' && text !== null) {
            e.stopPropagation();
            setText(null);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            step(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
      />
      <span className="unit" aria-hidden="true">
        {unit}
      </span>
      <button type="button" aria-label={`Raise the ${what}`} data-testid="zone-target-plus" onClick={() => step(1)}>
        +
      </button>
    </span>
  );
}
