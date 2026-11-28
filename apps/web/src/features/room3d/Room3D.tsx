// The 3D dollhouse (PLAN §1 UI, Phase 3). React is only the wrapper: the three.js work lives in scene.ts.
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CALC_LABEL, intentInkColor } from '@intent-studio/core';
import { studio, useStudio } from '../../state/instance';
import { paintedIntent, WALL_SPAN_KINDS } from '../../state/paint';
import { ZoneCard } from '../zone/ZoneCard';
import { NewZoneCard, type NewZone } from '../zone/NewZoneCard';
import { headline, withHeadline } from '../zone/targetMath';
import type { Rect } from '../zone/position';
import { planToThree, type V3 } from './describe';
import { pickWall, pickZone, wallSpan, type WallHit, type WallSpan } from './pick';
import { intentPose, presetPose, wallPose, type PresetName } from './camera';
import { calcDesignHeat, designHeat } from './heat';
import { freshCalc } from '../../state/store';
import { illuminanceUnit, illuminanceValue } from '../../state/display';
import { roomHeatScale } from '../plan/heat';
import { loadContextMesh } from './meshContext';
import { litPreview, EV_MAX, EV_MIN, type LitPreview } from './litPreview';
import { DollhouseView } from './scene';
import './room3d.css';

/** A pointer that moves less than this (CSS px) between down and up is a click, not an orbit. */
const CLICK_SLOP = 5;
/** The kind a wall drawn in 3D starts as. */
const WALL_FALLBACK = 'WallWash' as const;

/** A wall span as a quad just in front of its wall (three space). */
function spanQuad(span: WallSpan, inward: { x: number; y: number }): V3[] {
  const o = 0.06;
  const at = (p: { x: number; y: number }, z: number) => planToThree(p.x + inward.x * o, p.y + inward.y * o, z);
  return [at(span.from, span.bottom), at(span.to, span.bottom), at(span.to, span.top), at(span.from, span.top)];
}

interface WallDrag {
  start: WallHit;
  end: WallHit;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface DisplayStats {
  sourceTriangles: number;
  triangles: number;
  droppedMeshes: number;
  decimated: boolean;
}

export function Room3D() {
  const design = useStudio((s) => s.design);
  const estimates = useStudio((s) => s.estimates);
  const calc = useStudio((s) => freshCalc(s));
  const rooms = useStudio((s) => s.rooms);
  const roomId = useStudio((s) => s.roomId);
  const selectedId = useStudio((s) => s.selectedIntentId);
  const units = useStudio((s) => s.units);
  const tool = useStudio((s) => s.tool);
  // beside the plan (split view) the plan owns the cards and the drawing
  const only = useStudio((s) => s.viewMode === '3d');
  const drawing = only && tool !== 'Select';
  // heat follows the plan's heat toggle, so the two views never disagree
  const heatOn = useStudio((s) => s.overlay === 'heatmap');
  const assetId = rooms.find((r) => r.id === roomId)?.sourceAssetId ?? null;

  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<DollhouseView | null>(null);
  const framedRoom = useRef<string | null>(null);
  const meshCache = useRef<{ id: string; root: Awaited<ReturnType<typeof loadContextMesh>> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [display, setDisplay] = useState(false);
  const [ceilingOn, setCeilingOn] = useState(false);
  const [meshOn, setMeshOn] = useState(false);
  const [meshNote, setMeshNote] = useState<string | null>(null);
  const [wallIdx, setWallIdx] = useState(0);
  const [litOn, setLitOn] = useState(false);
  const [ev, setEv] = useState(0);
  const [shadowsOn, setShadowsOn] = useState(false);
  const [lit, setLit] = useState<LitPreview | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pending, setPending] = useState<{ span: WallSpan; rect: Rect } | null>(null);
  const drag = useRef<WallDrag | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  // renderer lifetime
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      viewRef.current = new DollhouseView(host);
    } catch {
      setFailed(true);
      return;
    }
    return () => {
      viewRef.current?.dispose();
      viewRef.current = null;
      framedRoom.current = null;
    };
  }, []);

  // the canvas size, for placing the zone cards
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => setSize({ w: host.clientWidth, h: host.clientHeight }));
    ro.observe(host);
    setSize({ w: host.clientWidth, h: host.clientHeight });
    return () => ro.disconnect();
  }, []);

  // the selected zone stands out on its wall or floor
  useEffect(() => viewRef.current?.setSelected(selectedId ?? null), [selectedId, design, failed]);

  // + Zone off (or a new room): drop a half-drawn wall zone
  useEffect(() => {
    if (drawing) return;
    drag.current = null;
    setPending(null);
    viewRef.current?.setDraft(null);
    viewRef.current?.setOrbit(true);
  }, [drawing, design?.room.id]);

  // geometry (rebuilt when the solved design changes)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !design) return;
    view.setDesign(design);
    if (framedRoom.current !== design.room.id) {
      framedRoom.current = design.room.id;
      view.setPose(presetPose(design, 'default'));
    }
    // keep the heat layer in step with the (freshly rebuilt) content
  }, [design, failed]);

  // heat textures: computed off the animation loop, memoized per design object
  const hasEstimates = Object.keys(estimates).length > 0;
  // the plan's room scale and source, so a colour means the same level in both views
  const roomHeat = useMemo(() => (design ? roomHeatScale(design, calc) : null), [design, calc]);
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !design || !roomHeat) return;
    if (!hasEstimates) {
      view.setHeat(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      if (cancelled) return;
      // the full calculation's grids while it matches the design, else the quick estimate
      const { scale, full } = roomHeat;
      view.setHeat(full && calc ? calcDesignHeat(calc, scale) : designHeat(design, scale));
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [design, hasEstimates, estimates, failed, calc, roomHeat]);

  useEffect(() => viewRef.current?.setHeatVisible(heatOn), [heatOn, design, failed]);
  useEffect(() => viewRef.current?.setCeilingVisible(ceilingOn), [ceilingOn, design, failed]);

  // lit preview: one spot per fixture (capped), rebuilt with the design
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !design) return;
    const next = litOn ? litPreview(design) : null;
    view.setLit(next);
    setLit(next);
  }, [design, litOn, failed]);
  useEffect(() => viewRef.current?.setExposureEv(ev), [ev, litOn, failed]);
  useEffect(() => viewRef.current?.setShadows(shadowsOn), [shadowsOn, litOn, failed]);

  // imported mesh context
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (!meshOn || !assetId) {
      view.setContext(null);
      setMeshNote(null);
      return;
    }
    const ctl = new AbortController();
    void (async () => {
      let entry = meshCache.current;
      if (!entry || entry.id !== assetId) {
        entry = { id: assetId, root: await loadContextMesh(assetId, ctl.signal) };
        meshCache.current = entry;
      }
      if (ctl.signal.aborted) return;
      if (entry.root) {
        view.setContext(entry.root);
        const d = entry.root.userData.display as DisplayStats | undefined;
        setMeshNote(
          d && (d.decimated || d.droppedMeshes > 0)
            ? `Imported mesh simplified for display (${d.triangles.toLocaleString()} of ${d.sourceTriangles.toLocaleString()} triangles).`
            : null,
        );
      } else setMeshNote('Imported mesh unavailable');
    })();
    return () => {
      ctl.abort();
      viewRef.current?.setContext(null); // detaches (and disposes) the shown copy; reloaded on next toggle
      meshCache.current = null;
    };
  }, [meshOn, assetId, failed]);

  if (!design) return null;
  const selected = design.intents.find((i) => i.id === selectedId);
  const go = (name: PresetName) => viewRef.current?.setPose(presetPose(design, name));
  const faceWall = () => {
    const n = design.room.walls.length;
    if (n === 0) return;
    const next = wallIdx % n;
    const pose = wallPose(design, next);
    if (pose) viewRef.current?.setPose(pose);
    setWallIdx(next + 1);
  };
  const focus = () => {
    const intent = design.intents.find((i) => i.id === selectedId);
    if (!intent) return;
    const pose = intentPose(design, intent);
    if (pose) viewRef.current?.setPose(pose);
  };

  const local = (e: ReactPointerEvent) => {
    const r = hostRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const showDraft = (d: WallDrag) => {
    const span = wallSpan(design.room, d.start.wall, d.start, d.end);
    const wall = design.room.walls[d.start.wall];
    viewRef.current?.setDraft(span && wall ? spanQuad(span, wall.inward) : null, intentInkColor(WALL_FALLBACK));
  };
  // capture: runs before the orbit controls see the press, so a drag across a wall draws instead of orbiting
  const onPointerDownCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    const view = viewRef.current;
    if (!view || e.button !== 0) return;
    down.current = { x: e.clientX, y: e.clientY };
    if (!drawing || pending) return;
    const hit = pickWall(design.room, view.rayAt(e.clientX, e.clientY));
    if (!hit) return;
    view.setOrbit(false);
    const p = local(e);
    drag.current = { start: hit, end: hit, x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    showDraft(drag.current);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const view = viewRef.current;
    if (!d || !view) return;
    const hit = pickWall(design.room, view.rayAt(e.clientX, e.clientY));
    if (!hit || hit.wall !== d.start.wall) return;
    const p = local(e);
    drag.current = { ...d, end: hit, x1: p.x, y1: p.y };
    showDraft(drag.current);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const view = viewRef.current;
    const d = drag.current;
    const start = down.current;
    down.current = null;
    if (d) {
      drag.current = null;
      view?.setOrbit(true);
      const span = wallSpan(design.room, d.start.wall, d.start, d.end);
      if (!span) {
        view?.setDraft(null);
        return;
      }
      setPending({
        span,
        rect: {
          x0: Math.min(d.x0, d.x1),
          y0: Math.min(d.y0, d.y1),
          x1: Math.max(d.x0, d.x1),
          y1: Math.max(d.y0, d.y1),
        },
      });
      return;
    }
    if (!view || !start || drawing || pending) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP) return; // an orbit, not a click
    studio.getState().select(pickZone(design, view.rayAt(e.clientX, e.clientY)));
  };
  const cancelPending = () => {
    setPending(null);
    viewRef.current?.setDraft(null);
  };
  const addWallZone = (z: NewZone) => {
    if (!pending) return;
    const st = studio.getState();
    const target = { wallSpan: pending.span };
    // the card's headline value becomes a target range, so the zone, its label and its target are one undo step
    const preview = paintedIntent(design.room, z.kind, target);
    const range =
      preview && z.target !== null && z.target !== headline(preview.target, preview.kind)
        ? withHeadline(preview.target, preview.kind, z.target)
        : undefined;
    const id = st.paintIntent(z.kind, target, { label: z.name || undefined, target: range });
    cancelPending();
    if (!id) return;
    st.setTool('Select');
    st.select(id);
  };

  return (
    <div className="room3d" role="region" aria-label="3D view">
      <div className="room3d-bar" role="toolbar" aria-label="3D view controls">
        <button type="button" aria-label="Default view, south-east 35 degrees" onClick={() => go('default')}>
          Default
        </button>
        <button type="button" aria-label="Top view" onClick={() => go('top')}>
          Top
        </button>
        <button type="button" aria-label="Eye level view, 5.5 feet" onClick={() => go('eye')}>
          Eye level
        </button>
        <button
          type="button"
          aria-label="Face wall (next one)"
          title="Face the next wall"
          onClick={faceWall}
          disabled={design.room.walls.length === 0}
        >
          Face wall
        </button>
        <span className="sep" aria-hidden="true" />
        <button
          type="button"
          aria-label={selected ? `Focus on ${selected.label}` : 'Focus on the selected intent (select one first)'}
          title={selected ? `Focus on ${selected.label}` : 'Click a zone (on the floor or a wall) to select it'}
          onClick={focus}
          disabled={!selected}
        >
          Focus
        </button>
        <span className="sep" aria-hidden="true" />
        <button
          type="button"
          aria-expanded={display}
          aria-controls="room3d-display"
          onClick={() => setDisplay((v) => !v)}
        >
          Display
        </button>
      </div>
      {display && (
        <div className="room3d-bar room3d-display" id="room3d-display" role="group" aria-label="Display options">
          <button
            type="button"
            aria-pressed={ceilingOn}
            aria-label="Toggle ceiling"
            onClick={() => setCeilingOn((v) => !v)}
          >
            Ceiling
          </button>
          <button
            type="button"
            aria-pressed={litOn}
            aria-label="Toggle lit preview (preview, not a calculation)"
            onClick={() => setLitOn((v) => !v)}
          >
            Lit preview
          </button>
          {litOn && (
            <>
              <label className="room3d-ctl">
                Exposure
                <input
                  type="range"
                  min={EV_MIN}
                  max={EV_MAX}
                  step={0.25}
                  value={ev}
                  aria-label="Exposure (EV)"
                  onChange={(e) => setEv(Number(e.target.value))}
                />
                <output>{ev > 0 ? `+${ev}` : ev} EV</output>
              </label>
              <label className="room3d-ctl">
                <input type="checkbox" checked={shadowsOn} onChange={(e) => setShadowsOn(e.target.checked)} />
                Shadows (slower)
              </label>
            </>
          )}
          {assetId && (
            <button
              type="button"
              aria-pressed={meshOn}
              aria-label="Toggle imported mesh context"
              onClick={() => setMeshOn((v) => !v)}
            >
              Imported mesh
            </button>
          )}
        </div>
      )}
      <div
        className={`room3d-canvas${drawing ? ' is-drawing' : ''}`}
        ref={hostRef}
        data-testid="room3d-canvas"
        onPointerDownCapture={onPointerDownCapture}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          down.current = null;
          viewRef.current?.setOrbit(true);
          if (!pending) viewRef.current?.setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && drawing && !pending) studio.getState().setTool('Select');
        }}
      >
        {failed && <div className="room3d-msg">The 3D view needs WebGL, which is not available here.</div>}
        {drawing && !pending && !failed && (
          <span className="room3d-hint" role="status">
            Drag across a wall to draw a wall zone. Floor zones are drawn on the plan.
          </span>
        )}
        {only && selected && !pending && !drawing && (
          <ZoneCard label={null} width={size.w} height={size.h} onClose={() => viewRef.current?.setSelected(null)} />
        )}
        {pending && (
          <NewZoneCard
            key={`${pending.span.wallIndex}:${pending.span.from.x},${pending.span.from.y}:${pending.span.to.x},${pending.span.to.y}`}
            room={design.room}
            rect={pending.rect}
            width={size.w}
            height={size.h}
            units={units}
            fallbackKind={WALL_FALLBACK}
            kinds={WALL_SPAN_KINDS}
            onAdd={addWallZone}
            onCancel={cancelPending}
          />
        )}
        <span className="room3d-note">
          {litOn
            ? `Preview, not a calculation.${lit?.merged ? ` ${lit.total} lights merged into ${lit.spots.length} representative lights.` : ''} `
            : hasEstimates && heatOn && roomHeat
              ? `Heat (estimate): ${illuminanceValue(roomHeat.scale.min, units)} to ${illuminanceValue(roomHeat.scale.max, units)} ${illuminanceUnit(units)}, the same room scale as the plan. ${roomHeat.full ? `${CALC_LABEL}.` : 'Quick estimate.'} `
              : ''}
          {meshNote ?? ''}
        </span>
      </div>
    </div>
  );
}
