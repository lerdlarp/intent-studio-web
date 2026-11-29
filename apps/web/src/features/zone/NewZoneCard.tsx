// The new-zone card (v2): after a drag with + Zone, a small popover beside the drawn rectangle asks for a name (focused),
// a kind (guessed from the name until picked, shown with its colour) and a target, then Add zone. Escape cancels and
// the plan clears the drawn rectangle. The solver lays out fixtures once the zone is added.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  INTENT_KINDS,
  defaultTarget,
  intentInkColor,
  intentInkName,
  type IntentKind,
  type StudioRoom,
} from '@intent-studio/core';
import { illuminanceUnit } from '../../state/display';
import type { Units } from '../../state/store';
import { matchKind } from './guessKind';
import { cardBesideRect, type CardPos, type Rect } from './position';
import { headline, levelText, parseLevel } from './targetMath';
import './zone.css';

/** What the designer chose: the name (may be empty: the default label stays), the kind and the target in fc (null:
 * keep the kind's default). */
export interface NewZone {
  name: string;
  kind: IntentKind;
  target: number | null;
}

/** The kind's default headline level for this room (the average; a keep-dim cap), in fc. */
export function defaultLevel(room: StudioRoom, kind: IntentKind): number | null {
  const ambient = kind === 'Accent' ? defaultTarget(room, 'Ambient', null, null).target.average : null;
  return headline(defaultTarget(room, kind, null, ambient).target, kind);
}

export function NewZoneCard({
  room,
  rect,
  width,
  height,
  units,
  fallbackKind,
  kinds = INTENT_KINDS,
  onAdd,
  onCancel,
}: {
  room: StudioRoom;
  /** The drawn shape's screen bounds (canvas CSS px). */
  rect: Rect;
  width: number;
  height: number;
  units: Units;
  /** The kind when the name gives no hint (the drawing tool's kind). */
  fallbackKind: IntentKind;
  /** The kinds on offer (a wall drawn in 3D offers only the kinds that sit on a wall); every kind by default. */
  kinds?: readonly IntentKind[];
  onAdd: (zone: NewZone) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [pos, setPos] = useState<CardPos | null>(null);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<IntentKind | null>(null);
  const [targetText, setTargetText] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const focused = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = cardBesideRect(rect, { w: el.offsetWidth, h: el.offsetHeight }, width, height);
    setPos((p) => (p && p.left === next.left && p.top === next.top && p.placement === next.placement ? p : next));
  });

  // focus the name once the card is placed: while it waits for its position it is hidden, and a hidden field takes no
  // focus (autoFocus would be lost)
  useEffect(() => {
    if (!pos || focused.current) return;
    focused.current = true;
    nameRef.current?.focus({ preventScroll: true });
  }, [pos]);

  const match = matchKind(name);
  const guessed = match !== null && kinds.includes(match) ? match : null;
  const kind = picked ?? guessed ?? fallbackKind;
  const unit = illuminanceUnit(units);
  const fallbackLevel = defaultLevel(room, kind);
  const shownTarget = targetText ?? (fallbackLevel === null ? '' : levelText(fallbackLevel, units));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = targetText === null ? null : parseLevel(targetText, units === 'metric');
    onAdd({ name: name.trim(), kind, target: typed });
  };

  return (
    <form
      ref={ref}
      className="zone-card new-zone-card"
      aria-label="New zone"
      data-testid="new-zone-card"
      data-placement={pos?.placement}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <header className="zone-card-head">
        <strong className="zone-card-name">New zone</strong>
      </header>
      <label className="sr-only" htmlFor="new-zone-name">
        Zone name
      </label>
      <input
        id="new-zone-name"
        className="new-zone-name"
        type="text"
        data-testid="new-zone-name"
        placeholder="Name, e.g. Exit path"
        maxLength={40}
        autoComplete="off"
        ref={nameRef}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="new-zone-row">
        <span className="new-zone-kind">
          <span className="kind-dot" style={{ background: intentInkColor(kind) }} aria-hidden="true" />
          <label className="sr-only" htmlFor="new-zone-kind">
            Kind
          </label>
          <select
            id="new-zone-kind"
            data-testid="new-zone-kind"
            value={kind}
            // a picked kind stops the guessing; the target follows the kind until the designer types one
            onChange={(e) => setPicked(e.target.value as IntentKind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {intentInkName(k)}
              </option>
            ))}
          </select>
        </span>
        <span className="new-zone-target">
          <label className="sr-only" htmlFor="new-zone-target">
            {kind === 'KeepDim' ? `Keep below, ${unit}` : `Target, ${unit}`}
          </label>
          <input
            id="new-zone-target"
            type="text"
            inputMode="decimal"
            data-testid="new-zone-target"
            size={4}
            value={shownTarget}
            placeholder="–"
            onChange={(e) => setTargetText(e.target.value)}
          />
          <span className="unit">{unit}</span>
          <span className="muted small">{kind === 'KeepDim' ? 'max' : 'target'}</span>
        </span>
      </div>
      <footer className="zone-card-foot">
        <span className="muted small" aria-live="polite">
          {picked === null && guessed !== null ? 'Guessed from the name' : ''}
        </span>
        <button type="submit" className="primary" data-testid="new-zone-add">
          Add zone
        </button>
      </footer>
    </form>
  );
}
