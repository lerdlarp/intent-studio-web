// The room table's luminaire cell: a select-like button (type letter, name, "Generic" chip) that opens a menu of the
// zone's luminaires: the project's real products (library first), then the generic types that suit the zone (one row
// each, never one per lumen package). Picking a type calls setProductType (the solver sizes its package); a product calls
// setProduct; "Upload an IES file" opens the project Library. The menu is anchored to the cell (fixed, in a portal so
// the table's scroll box does not clip it) and opens upward when there is no room below.
//
// No resulting estimate is shown per option: changing the product re-solves the zone's layout, and no existing helper
// gives the zone's estimate after that re-solve without running the solver, so the number is left out.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { productKey } from '@intent-studio/core';
import { studio, useStudio } from '../../state/instance';
import { productCatalog } from '../../state/store';
import { productOptions } from '../inspector/productOptions';
import { pickerOptions, pickerTypeName, type PickerOption, type TableRow } from './rows';

const GAP = 4;
const MARGIN = 8;
const MIN_WIDTH = 300;

interface Place {
  left: number;
  width: number;
  top: number | null;
  bottom: number | null;
  maxHeight: number;
}

function place(cell: DOMRect, menuHeight: number): Place {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(Math.max(cell.width, MIN_WIDTH), vw - 2 * MARGIN);
  const left = Math.min(Math.max(cell.left, MARGIN), vw - width - MARGIN);
  const below = vh - cell.bottom - GAP - MARGIN;
  const above = cell.top - GAP - MARGIN;
  // below by default; upward when the menu does not fit below and there is more room above
  if (menuHeight <= below || below >= above)
    return { left, width, top: cell.bottom + GAP, bottom: null, maxHeight: below };
  return { left, width, top: null, bottom: vh - cell.top + GAP, maxHeight: above };
}

function Check() {
  return (
    <svg className="lum-check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg className="lum-chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function Menu({
  row,
  anchor,
  onClose,
  onLibrary,
}: {
  row: TableRow;
  anchor: HTMLButtonElement;
  onClose: (refocus: boolean) => void;
  onLibrary: () => void;
}) {
  const design = useStudio((s) => s.design);
  const project = useStudio((s) => s.project);
  const projectProducts = useStudio((s) => s.projectProducts);
  const catalog = useMemo(() => productCatalog({ project, projectProducts }), [project, projectProducts]);
  const intent = design?.intents.find((i) => i.id === row.intentId) ?? null;
  const options = useMemo<PickerOption[]>(() => {
    if (!design || !intent) return [];
    const uploaded = new Set(projectProducts.map(productKey));
    return pickerOptions(design, intent, productOptions(design.room, intent, catalog), uploaded);
  }, [design, intent, catalog, projectProducts]);
  const typeName = design && intent ? pickerTypeName(design, intent) : row.name;

  const menu = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLElement | null)[]>([]);
  const [pos, setPos] = useState<Place | null>(null);
  const titleId = useId();

  const reposition = useCallback(() => {
    const h = menu.current?.scrollHeight ?? 0;
    setPos(place(anchor.getBoundingClientRect(), h));
  }, [anchor]);
  useLayoutEffect(reposition, [reposition, options.length]);
  useEffect(() => {
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [reposition]);

  // focus the current choice (else the first row) once the menu is placed: until then it is hidden, and a hidden row
  // takes no focus, so Escape and the arrow keys would not reach the menu
  const focused = useRef(false);
  useEffect(() => {
    if (!pos || focused.current) return;
    focused.current = true;
    const k = Math.max(
      0,
      options.findIndex((o) => o.current),
    );
    items.current[k]?.focus();
  }, [pos, options]);

  // click outside closes (the cell toggles itself)
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || anchor.contains(t)) return;
      onClose(false);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [anchor, onClose]);

  if (!intent) return null;

  const pick = (o: PickerOption) => {
    if (!o.current) {
      if (o.family) studio.getState().setProductType(row.intentId, o.family);
      else studio.getState().setProduct(row.intentId, o.product);
    }
    onClose(true);
  };
  const upload = () => {
    onClose(false);
    onLibrary();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const list = items.current.filter((x): x is HTMLElement => x !== null);
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (k: number) => list[(k + list.length) % list.length]?.focus();
    switch (e.key) {
      case 'ArrowDown':
        go(at + 1);
        break;
      case 'ArrowUp':
        go(at < 0 ? list.length - 1 : at - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(list.length - 1);
        break;
      case 'Escape':
        onClose(true);
        break;
      case 'Tab':
        onClose(false);
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const style: CSSProperties = pos
    ? {
        left: pos.left,
        width: pos.width,
        maxHeight: pos.maxHeight,
        ...(pos.top !== null ? { top: pos.top } : { bottom: pos.bottom! }),
      }
    : { visibility: 'hidden', left: 0, top: 0 };

  return createPortal(
    <div
      ref={menu}
      className={`lum-menu${pos && pos.top === null ? ' is-up' : ''}`}
      role="menu"
      aria-labelledby={titleId}
      data-testid="luminaire-menu"
      style={style}
      onKeyDown={onKeyDown}
    >
      <div className="lum-menu-head small">
        <span id={titleId}>Choose for {typeName}</span>
        <span className="muted">{row.label} becomes</span>
      </div>
      {options.map((o, k) => (
        <div
          key={o.id}
          ref={(el) => {
            items.current[k] = el;
          }}
          role="menuitemradio"
          aria-checked={o.current}
          tabIndex={-1}
          className={`lum-option${o.current ? ' is-current' : ''}`}
          data-testid="luminaire-option"
          data-product-id={o.id}
          onClick={() => pick(o)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              pick(o);
            }
          }}
        >
          <span className="lum-option-text">
            <span className="lum-option-name">{o.name}</span>
            <span className="lum-option-source muted small">
              {o.source}
              {o.suggested ? ' · suggested for this zone' : ''}
            </span>
          </span>
          {o.current && <Check />}
        </div>
      ))}
      <div className="lum-menu-rule" role="separator" />
      <div
        ref={(el) => {
          items.current[options.length] = el;
        }}
        role="menuitem"
        tabIndex={-1}
        className="lum-option lum-upload"
        data-testid="upload-ies"
        onClick={upload}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            upload();
          }
        }}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        Upload an IES file
      </div>
    </div>,
    document.body,
  );
}

export function LuminairePicker({ row, onLibrary }: { row: TableRow; onLibrary: () => void }) {
  const [open, setOpen] = useState(false);
  const cell = useRef<HTMLButtonElement>(null);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) cell.current?.focus();
  }, []);
  // the zone's row went away (deleted, undone) or became keep-dim: nothing to choose for
  useEffect(() => {
    if (!row.product) setOpen(false);
  }, [row.product]);

  return (
    <>
      <button
        ref={cell}
        type="button"
        className="lum-cell"
        data-testid="luminaire-cell"
        data-intent-id={row.intentId}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!row.product}
        title={row.product ? `${row.name}${row.generic ? ', generic stand-in' : ''}` : 'This zone is kept dim'}
        onClick={(e) => {
          // the row's own click selects the zone; opening the menu should not re-run it on every toggle
          e.stopPropagation();
          if (!open) studio.getState().select(row.intentId);
          setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
          e.stopPropagation();
        }}
      >
        {row.tag && <span className="lum-tag">{row.tag}</span>}
        <span className="lum-name">{row.name}</span>
        {row.generic && <span className="lum-chip small">Generic</span>}
        {row.product && <Chevron />}
      </button>
      {open && cell.current && <Menu row={row} anchor={cell.current} onClose={close} onLibrary={onLibrary} />}
    </>
  );
}
