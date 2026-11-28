// The room table under the bottom bar: one row per accepted zone (design order, as the room result lists them) with
// its target, estimate, luminaire (a picker), quantity and watts, and the room totals. Clicking a row selects the zone
// on the plan; the selected zone's row is highlighted and scrolled into view. Open suggestions are not listed: they
// are drawn on the plan as the proposal. Every illuminance value is an estimate, shown in the designer's units.
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { floorArea, format0_1, formatGrouped, intentInkColor } from '@intent-studio/core';
import { studio, useStudio } from '../../state/instance';
import { illuminanceUnit, illuminanceValue, lpd, targetText } from '../../state/display';
import type { Units } from '../../state/store';
import { LuminairePicker } from './LuminairePicker';
import { tableRows, tableTotals, type TableRow } from './rows';
import './table.css';

/** A target or estimate value in display units, without the unit. */
const fcValue = (fc: number, units: Units, whole = false): string =>
  units === 'imperial' && whole ? format0_1(fc) : illuminanceValue(fc, units);

function TargetCell({ row, units }: { row: TableRow; units: Units }) {
  const t = row.target;
  const title = targetText(t, units);
  if (t.average !== null) return <td title={title}>{fcValue(t.average, units, true)}</td>;
  if (t.minimum !== null) return <td title={title}>min {fcValue(t.minimum, units, true)}</td>;
  if (t.maximum !== null) return <td title={title}>max {fcValue(t.maximum, units, true)}</td>;
  return <td className="muted">—</td>;
}

function EstimateCell({ row, units }: { row: TableRow; units: Units }) {
  if (row.estimate === null) return <td className="muted">—</td>;
  const missed = row.status === 'Under' || row.status === 'Over';
  const miss = row.miss;
  return (
    <td className={`room-table-est${missed ? ' is-miss' : ''}`} title={`${row.statusText} (estimate)`}>
      <strong>{fcValue(row.estimate, units)}</strong>
      {miss && (
        <span className="room-table-short muted small">
          {`${miss.of === 'minimum' ? 'min ' : ''}${miss.kind} ${fcValue(miss.by, units)}`}
        </span>
      )}
    </td>
  );
}

export function RoomTable({ onLibrary }: { onLibrary: () => void }) {
  const design = useStudio((s) => s.design);
  const estimates = useStudio((s) => s.estimates);
  const units = useStudio((s) => s.units);
  const selected = useStudio((s) => s.selectedIntentId);
  const rows = useMemo(() => (design ? tableRows(design, estimates) : []), [design, estimates]);
  const totals = useMemo(() => tableTotals(rows, design ? floorArea(design.room) : 0), [rows, design]);
  const body = useRef<HTMLTableSectionElement>(null);

  // selecting a zone on the plan brings its row into view
  useEffect(() => {
    if (!selected) return;
    const tr = body.current?.querySelector<HTMLElement>(`tr[data-intent-id="${CSS.escape(selected)}"]`);
    tr?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  if (!design) return null;
  // one row takes Tab: the selected one, else the first (arrow keys move between rows)
  const focusId = rows.some((r) => r.intentId === selected) ? selected : (rows[0]?.intentId ?? null);
  const select = (id: string) => studio.getState().select(id);
  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (
        e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
      ) as HTMLElement | null;
      next?.focus();
    }
  };

  return (
    <div className="room-table-wrap">
      <table className="room-table" data-testid="room-table" role="grid" aria-readonly="true" aria-label="Zones">
        <thead>
          <tr>
            <th scope="col">Zone</th>
            <th scope="col">Target</th>
            <th scope="col">Estimate</th>
            <th scope="col">Luminaire</th>
            <th scope="col">Qty</th>
            <th scope="col">Watts</th>
            <th scope="col" className="room-table-hint">
              {`${illuminanceUnit(units)} · estimate`}
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.length === 0 && (
            <tr className="room-table-empty">
              <td colSpan={7} className="muted">
                No zones yet. Add one with + Zone, or describe the room.
              </td>
            </tr>
          )}
          {rows.map((r) => {
            const on = r.intentId === selected;
            return (
              <tr
                key={r.intentId}
                data-testid="table-row"
                data-intent-id={r.intentId}
                aria-selected={on}
                tabIndex={r.intentId === focusId ? 0 : -1}
                className={on ? 'is-selected' : undefined}
                onClick={() => select(r.intentId)}
                onKeyDown={(e) => onRowKey(e, r.intentId)}
              >
                <th scope="row">
                  <span className="room-table-zone">
                    <span
                      className="room-table-dot"
                      style={{ background: intentInkColor(r.kind) }}
                      aria-hidden="true"
                    />
                    {r.label}
                  </span>
                </th>
                <TargetCell row={r} units={units} />
                <EstimateCell row={r} units={units} />
                <td className="room-table-lum">
                  <LuminairePicker row={r} onLibrary={onLibrary} />
                </td>
                <td>{r.qty}</td>
                <td>{formatGrouped(r.watts)}</td>
                <td aria-hidden="true" />
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} className="room-table-note muted">
              Room lumen method at each zone&apos;s own height. Every value is an estimate.
            </td>
            <td>
              <strong>{totals.qty}</strong>
            </td>
            <td>
              <strong>{formatGrouped(totals.watts)}</strong>
            </td>
            <td className="room-table-lpd muted">{lpd(totals.lpd, units)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
