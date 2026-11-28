// The studio store (PLAN §2C, mirrors the original StudioViewModel). Per open room it holds one solved design.
//
// Every change: snapshot for undo (edits to the same field of the same intent within 1 s coalesce) → solve (core
// solveAll, via pipeline.ts) → bump revision → debounced estimate (estimateAll + power) → debounced autosave
// (PUT design with the server revision; 409 → reload and report) → calculation marked stale.
//
// Suggestions come from core `seed(room)` when a room has never been saved. Accepting turns `isSuggestion` off,
// re-solves, then asks /api/ai/advise and applies advice only to fields the designer has not edited.
//
// Phase 3 adds the plan's actions: painted intents (core defaults, then advice like an accepted suggestion), moving a
// fixture (pins it and marks the intent hand-tuned, which the solver then keeps as is), behaviour / target / plane /
// label / product edits, describe (free text → /api/ai/interpret, offline interpreter fallback), and the view state
// the plan and 3D view share: selection, active tool and overlay mode (view state is not part of undo).
//
// Phase 4: accepted / painted / described intents get core `defaultCct` (marked `cctSuggested`; a designer CCT is
// never replaced by advice), "Suggest a design" (/api/ai/propose → open suggestions only, rules fallback = core seed),
// and the suggestions' source ('ai' / 'rules') and agent rationale (saved with the design as the optional
// `suggestions` draft field, so a reload keeps them).
//
// Phase 5: the full calculation (`calculate` → worker via workers/calcClient, cancellable, progress 0..1) keeps its
// result with the revision it was started for; it is stale once the design revision moves past it. The project's
// product library (uploaded IES products) is loaded per project and feeds the inspector's ranker (`productCatalog`).
//
// v2 (no steps): the room screen has one prompt. `proposeFromPrompt` turns it into a proposal: open suggestions only
// (dashed on the plan), composed from the existing AI calls, each with its deterministic fallback (room intent
// providers → propose → interpret; see ai/proposal.ts). `keepProposal` accepts them (and the drafted room intent) and
// `discardProposal` dismisses them, each as one undo step. A never-saved room opens empty: no seed, no draft.
//
// Phase 6: with a `solver` (the worker client, workers/solveClient) a change shows a provisional design at once (the
// edited intents with their previous fixtures, `solving` true) and the worker returns the solved design with its quick
// estimate; only the reply for the latest revision is applied (rapid edits coalesce in the client). Saves, flush and
// the full calculation wait for the pending solve. Without a solver (tests, no Worker) every change solves inline and
// synchronously, exactly as before. Autosave failures keep the local design and retry with backoff.
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  DEMO_ROOM_NAMES,
  EMPTY_UUID,
  OFFLINE_ISSUE,
  CCT_VALUES,
  PATTERNS,
  applyAdviceWithCct,
  asProject,
  toSnapshot,
  withDefaultCct,
  defaultTarget,
  demoRoom,
  fallbackAi,
  interpret,
  planeEquals,
  productOf,
  productKey,
  unionOverlappingRegions,
  contains,
  inRoom,
  zoneAt,
  cross,
  norm,
  dot,
  unit,
  heading,
  perp,
  roundHalfEven,
  seed,
  slimIntents,
  targetEquals,
  applyRoomIntent,
  demoDraft,
  targetForLevel,
  fitDraftBrief,
  type RoomBrief,
  type RoomIntentDraft,
  type ZonePick,
  type CalcResult,
  type DemoRoomName,
  type DraftSuggestions,
  type IntentAdvice,
  type IntentBehavior,
  type IntentEstimate,
  type IntentKind,
  type LightingIntent,
  type P2,
  type PowerSummary,
  type RoomDesign,
  type StudioProduct,
  type StudioRoom,
  type StudioFixture,
  type StudioTool,
  type TargetRange,
  type Workplane,
  byFamily as nominalOfFamily,
  family as familyOfProduct,
  genericFor,
  type FamilyId,
} from '@intent-studio/core';
import { ApiError, type AiSource, type ProjectView, type RoomSummary, type StudioApi } from '../api/client';
import { History, snapshotOf, type Snapshot } from './history';
import { defaultProviders, draftRoomIntent, type RoomIntentProvider } from '../ai/roomIntent';
import { AREA_KINDS, acceptInterpreted, acceptProposed, paintedIntent, type PaintTarget } from './paint';
import {
  MAX_PROPOSAL,
  asSuggestions,
  cleanPrompt,
  shapeProposal,
  withPromptHints,
  withoutSameZones,
} from '../ai/proposal';
import {
  adoptSolved,
  cloneIntents,
  estimateDesign,
  provisionalDesign,
  replaceIntent,
  solveDesign,
  solveRequest,
} from './pipeline';
import type { Solver } from '../workers/solveClient';
import { CALC_CRASH_NOTICE, runCalculation, type CalcRun } from '../workers/calcClient';

export type { PaintTarget } from './paint';

export type Units = 'imperial' | 'metric';
export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict';
export type Screen = 'home' | 'project' | 'room';
/** Plan / 3D overlay: the design only, or the estimate heatmap per intent zone. */
export type Overlay = 'none' | 'heatmap';
/** Room screen views: the plan, plan and 3D side by side, or 3D alone. */
export type ViewMode = '2d' | 'split' | '3d';
/** The room screen's steps, in order (Room · Intent · Zones · Luminaires · Check). */
export const ROOM_STEPS = ['intent', 'zones', 'luminaires', 'check'] as const;
export type RoomStep = (typeof ROOM_STEPS)[number];
/** Designer edits of the room intent; level / cct / measuredAt also edit the base (Ambient) intent. */
export type BriefPatch = Partial<Pick<RoomBrief, 'spaceType' | 'purpose' | 'cct' | 'level' | 'measuredAt'>>;

/** Behaviour knobs the designer can set (sanitised by `setBehavior`). */
export type BehaviorPatch = Partial<
  Pick<
    IntentBehavior,
    | 'density'
    | 'pattern'
    | 'quantity'
    | 'cct'
    | 'mountingHeight'
    | 'keepDimMargin'
    | 'wallOffset'
    | 'aimAngle'
    | 'alignToCeilingGrid'
  >
>;

/** Preview the exact grid position used when a fixture is dropped. */
export function snapFixtureCenter(room: StudioRoom, intent: LightingIntent, center: P2, fixture?: StudioFixture): P2 {
  const grid = room.ceilingGrid;
  if (!grid || !intent.behavior.alignToCeilingGrid || (fixture && fixture.mount !== 'ceiling') || zoneAt(room, center))
    return center;
  const { origin, u, v } = grid;
  const det = cross(u, v);
  if (Math.abs(det) < 1e-6 || norm(u) < 0.2 || norm(v) < 0.2) return center;
  const product = productOf(room, intent);
  const length = product.isRound ? Math.max(product.length, product.width) : product.length;
  const width = product.isRound ? Math.max(product.length, product.width) : product.width;
  const dir = heading(fixture?.orientation ?? 0);
  const ext = (axis: P2) => Math.abs(dot(unit(axis), dir)) * length + Math.abs(dot(unit(axis), perp(dir))) * width;
  const ku = Math.max(1, roundHalfEven(ext(u) / norm(u)));
  const kv = Math.max(1, roundHalfEven(ext(v) / norm(v)));
  const d = { x: center.x - origin.x, y: center.y - origin.y };
  const a = roundHalfEven(cross(d, v) / det - ku / 2) + ku / 2;
  const b = roundHalfEven(cross(u, d) / det - kv / 2) + kv / 2;
  const snapped = { x: origin.x + u.x * a + v.x * b, y: origin.y + u.y * a + v.y * b };
  return inRoom(room, snapped) &&
    (intent.region.length < 3 || contains(intent.region, snapped)) &&
    !zoneAt(room, snapped)
    ? snapped
    : center;
}

/** Merge only equivalent accepted area intents, retaining the selected intent's descriptive fields. */
export function mergeOverlappingPreview(
  design: RoomDesign,
  intentId: string,
): { region: P2[]; intentIds: string[] } | null {
  const selected = design.intents.find((i) => i.id === intentId);
  if (!selected || selected.isSuggestion || !AREA_KINDS.has(selected.kind) || selected.region.length < 3) return null;
  const compatible = (i: LightingIntent) =>
    i.id !== intentId &&
    !i.isSuggestion &&
    i.kind === selected.kind &&
    i.wallIndex === selected.wallIndex &&
    i.objectIndex === selected.objectIndex &&
    planeEquals(i.plane, selected.plane) &&
    targetEquals(i.target, selected.target) &&
    JSON.stringify(i.behavior) === JSON.stringify(selected.behavior) &&
    productKey(productOf(design.room, i)) === productKey(productOf(design.room, selected));
  const remaining = design.intents.filter(compatible);
  const intentIds = [intentId];
  let region = selected.region;
  let changed = true;
  while (changed) {
    changed = false;
    for (let n = 0; n < remaining.length; n++) {
      const candidate = remaining[n]!;
      const merged = unionOverlappingRegions(region, candidate.region);
      if (!merged) continue;
      region = merged;
      intentIds.push(candidate.id);
      remaining.splice(n, 1);
      changed = true;
      break;
    }
  }
  return intentIds.length > 1 ? { region, intentIds } : null;
}

export const canMergeOverlappingIntents = (design: RoomDesign, intentId: string): boolean =>
  mergeOverlappingPreview(design, intentId) !== null;

export const DENSITY_MIN = 0.6;
export const DENSITY_MAX = 1.6;
export const TARGET_MAX_FC = 200;

export const DEMO_PROJECT_NAME = 'Demo rooms';
/**
 * Reason on the product choice the store writes when an intent becomes hand-tuned: the solver skips hand-tuned intents,
 * so the package it settled on is stored with the intent (and saved) instead of living only in the in-memory cache.
 * agentPicked stays true, so releasing the intent (which clears this choice) gives the package back to the solver.
 */
export const HAND_TUNED_PACKAGE_REASON = 'Kept from the layout you hand-tuned';
/** The reason on a type the designer switched to (agentPicked, so the solver still steps its lumen packages). */
export const TYPE_CHOSEN_REASON = 'The type you chose; sized to the target';
export const ESTIMATE_DELAY_MS = 120;
export const SAVE_DELAY_MS = 800;
export const SAVE_FAILED_PREFIX = 'Could not save this room:';
export const conflictNotice = (revision: number): string =>
  `This room was saved from somewhere else, so the saved design (revision ${revision}) was reloaded. Your last change was not kept.`;

/** Designer values for a newly painted zone (the new-zone card), applied in the paint's own undo step. */
export interface PaintOptions {
  label?: string;
  target?: TargetRange;
}

/** One designer edit of an intent field. */
export type IntentEdit =
  | { field: 'label'; value: string }
  | { field: 'target'; value: TargetRange }
  | { field: 'targetReason'; value: string }
  | { field: 'plane'; value: Workplane }
  | { field: 'behavior'; value: Partial<IntentBehavior> };

export interface StudioData {
  screen: Screen;
  units: Units;
  busy: string | null;
  error: string | null;
  /** The failed request behind `error` can be retried (`retryLast`). */
  canRetry: boolean;
  projects: ProjectView[];
  project: ProjectView | null;
  rooms: RoomSummary[];

  roomId: string | null;
  /** The solved design of the open room (never mutated after it is set). */
  design: RoomDesign | null;
  /** Local revision: bumps on every change of the open room. */
  revision: number;
  /** Design revision the server last confirmed (sent with every save). */
  serverRevision: number;
  /** Local revision that was last saved. */
  savedRevision: number;
  save: SaveStatus;
  /** After a failed autosave: when the next automatic retry runs (epoch ms); null otherwise. */
  saveRetryAt: number | null;
  estimates: Record<string, IntentEstimate>;
  power: PowerSummary | null;
  /** Local revision the estimates were computed for. */
  estimateRevision: number;
  /** A worker solve for the latest change is pending (the shown design is provisional). */
  solving: boolean;
  /** The last full calculation is out of date (the design revision moved past the one it was started for). */
  calcStale: boolean;
  /** Last finished full calculation (cancelled runs keep the previous one). */
  calcResult: CalcResult | null;
  /** A calculation is running. */
  calcRunning: boolean;
  /** 0..1 while running. */
  calcProgress: number;
  calcError: string | null;
  /** Wall-clock time of the last finished calculation (ms). */
  calcMs: number | null;
  /** The open project's product library (uploaded IES products), in listing order. */
  projectProducts: StudioProduct[];
  /** Project the product library was loaded for. */
  productsProjectId: string | null;
  advising: boolean;
  /** Latest AI issue ("The agent is offline — using rules"); null when the agent answered. */
  aiIssue: string | null;
  /** One-off report for the designer (e.g. a save conflict). */
  notice: string | null;
  canUndo: boolean;
  canRedo: boolean;

  /** Selected intent (plan / 3D / inspector share it); null when nothing is selected. */
  selectedIntentId: string | null;
  /** Selected fixture of the selected intent. */
  selectedFixtureId: string | null;
  tool: StudioTool;
  overlay: Overlay;
  viewMode: ViewMode;
  /** Zone under the pointer in the plan or the zone list (highlight only; not part of undo). */
  hoverIntentId: string | null;
  /** The room table is open (v2: the bottom bar's Table toggle; was the Results drawer). Independent of the selection. */
  resultsOpen: boolean;
  /** A short-lived message over the plan; `undo` offers the Undo action (e.g. after deleting a zone). */
  toast: { text: string; undo: boolean; at: number } | null;
  /** A describe request is in flight. */
  describing: boolean;
  /** A "Suggest a design" request or a prompt proposal (`proposeFromPrompt`) is in flight. */
  proposing: boolean;
  /** Where the open suggestions came from: the agent ('ai') or the rules ('rules'); null when unknown (reloaded). */
  suggestionSource: AiSource | null;
  /**
   * The agent's rationale per open suggestion ("Agent: …"), from its proposal trace. View state: the solver rewrites a
   * suggestion's trace and traces are not saved, so the rationale lives here until the suggestions are replaced.
   */
  rationale: Record<string, string>;
  /** Active step of the old stepped room screen. v2 has no steps: nothing in the store depends on it. */
  step: RoomStep;
  /** The room intent (persisted with the design as the optional `brief` draft field); null until drafted. */
  brief: RoomBrief | null;
  /** The brief changed since the last save (it is not part of the intent snapshot, so it has its own flag). */
  briefDirty: boolean;
  /** A provider is drafting the room intent. */
  drafting: boolean;
  /** Zones the drafted intent picks from the open suggestions (applied with the brief). */
  briefZones: ZonePick[];
  /** Luminaires step: the fixture type whose zones the plan emphasises (intent ids), or null. */
  highlightIntentIds: string[] | null;
}

export interface StudioActions {
  loadProjects(): Promise<void>;
  createProject(name: string): Promise<ProjectView | null>;
  openProject(id: string): Promise<void>;
  goHome(): Promise<void>;
  backToProject(): Promise<void>;
  /** Create (once) the demo project with the four core demo rooms, then open the named room. */
  openDemo(name: DemoRoomName): Promise<void>;
  /** Create a room on the server in the current project (import flow). */
  addRoom(room: StudioRoom, sourceAssetId: string | null): Promise<RoomSummary | null>;
  openRoom(roomId: string): Promise<void>;

  accept(id: string): void;
  acceptAll(): void;
  dismiss(id: string): void;
  removeIntent(id: string): void;
  editIntent(id: string, edit: IntentEdit): void;

  /**
   * Paint a new accepted intent of `kind`; returns its id (selected), or null when the input makes no intent. `opts`
   * (the new-zone card) sets the designer's label and target in the same undo step, exactly as setLabel / setTarget
   * would (trimmed label, sanitised target; a blank label or an inconsistent target is ignored).
   */
  paintIntent(kind: IntentKind, target: PaintTarget, opts?: PaintOptions): string | null;
  /** Move a fixture (by hand): pins it, marks its intent hand-tuned, re-solves. */
  moveFixture(intentId: string, fixtureId: string, center: P2): boolean;
  removeFixture(intentId: string, fixtureId: string): boolean;
  mergeOverlappingIntents(intentId: string): boolean;
  /** Give a hand-tuned intent back to the solver: clears hand-tuned and unpins its fixtures, re-solves. */
  releaseHandTuned(intentId: string): boolean;
  setBehavior(intentId: string, patch: BehaviorPatch): void;
  /**
   * Designer target (marks targetEdited; advice never overwrites it). Rejects inconsistent ranges. A hand-tuned zone goes
   * back to the solver, keeping the fixtures the designer moved, so a new target can bring deleted lights back.
   */
  setTarget(intentId: string, target: TargetRange, reason?: string): boolean;
  /** Back to the suggested target (core defaults, then advice), clearing targetEdited. */
  resetTarget(intentId: string): void;
  setPlane(intentId: string, plane: Workplane): void;
  setLabel(intentId: string, label: string): void;
  /** Choose a product for the intent (null = let the ranker / generic family decide). */
  setProduct(intentId: string, product: StudioProduct | null): void;
  /**
   * Switch the zone to a generic luminaire type: the solver picks that type's lumen package to land on the target (the
   * zone's default type goes back to automatic). Like a new target, it hands a hand-tuned zone back to the solver,
   * keeping the fixtures the designer moved.
   */
  setProductType(intentId: string, family: FamilyId): void;
  /** Free text → new intents (server interpret, offline interpreter fallback). Resolves with the new intent ids. */
  describe(text: string): Promise<string[]>;
  /**
   * "Suggest a design": /api/ai/propose → open suggestions (agent rationale in the trace). Replaces only the open
   * suggestions, never accepted intents; offline / failure → the core seed (source 'rules'). Resolves with the ids.
   */
  suggestDesign(): Promise<string[]>;
  /**
   * v2 prompt → a proposal of open suggestions (nothing is accepted, so Keep / Discard mean something); it replaces the
   * open suggestions, never accepted intents. With no accepted base (Ambient) yet, the room intent is drafted (providers
   * demo → agent → rules, refined by what the prompt states), the candidate zones come from /api/ai/propose (rules
   * fallback: the core seed; a demo room uses the seed its draft was written for) and are shaped by the draft, and the
   * prompt's own zones (interpret, offline interpreter fallback) are added where they are new. With a base, an empty
   * prompt is "Suggest a design" and a prompt is interpreted into suggestions. Empty prompt on an empty room = the
   * room's own draft. Sets `proposing` while it runs and `aiIssue` when an AI call fell back. Resolves with the ids.
   */
  proposeFromPrompt(text: string): Promise<string[]>;
  /** Accept every open suggestion, plus the room intent the proposal drafted, as one undo step. Returns the ids. */
  keepProposal(): string[];
  /** Dismiss every open suggestion as one undo step (the drafted room intent is only applied by Keep). */
  discardProposal(): void;
  select(intentId: string | null, fixtureId?: string | null): void;
  setTool(tool: StudioTool): void;
  setOverlay(overlay: Overlay): void;
  setViewMode(mode: ViewMode): void;
  setHover(intentId: string | null): void;
  setResultsOpen(open: boolean): void;
  dismissToast(): void;

  undo(): void;
  redo(): void;

  setUnits(units: Units): void;
  dismissIssue(): void;
  dismissNotice(): void;
  /** Show a one-off notice (e.g. the solver fell back to the main thread). */
  notify(text: string): void;
  /** Run any pending estimate now and save if there are unsaved changes. */
  flush(): Promise<void>;
  /** Resolves when the in-flight advice request (if any) has been applied. */
  adviceSettled(): Promise<void>;
  /** Resolves when the pending worker solve (if any) has been applied or dropped. */
  solveSettled(): Promise<void>;
  /** Run the request that failed last again (the error banner's Retry). */
  retryLast(): Promise<void>;
  dismissError(): void;
  /** Save now after a failed autosave (resets the backoff). */
  retrySave(): Promise<void>;

  /** Run the full calculation of the open design (cancels a running one). Resolves with the result (null if dropped). */
  calculate(): Promise<CalcResult | null>;
  cancelCalculation(): void;
  /** Replace the project's product library (the Library panel calls this after load / upload / delete). */
  setProjectProducts(products: readonly StudioProduct[], projectId?: string): void;
  loadProjectProducts(projectId: string): Promise<void>;
  setStep(step: RoomStep): void;
  /** Draft the room intent with the providers (demo → agent → rules); keeps a designer-edited brief. */
  draftBrief(force?: boolean): Promise<RoomBrief | null>;
  /** Designer edit of the brief; level / cct / measuredAt are applied to the base intent at once. */
  setBrief(patch: BriefPatch): void;
  /** Apply the drafted intent: accept the base and the draft's zones (one undo step). Returns the changed ids. */
  applyBrief(): string[];
  setHighlight(intentIds: string[] | null): void;
}

export type StudioState = StudioData & StudioActions;
export type StudioStore = StoreApi<StudioState>;

export interface StoreDeps {
  api: StudioApi;
  now?: () => number;
  estimateDelay?: number;
  saveDelay?: number;
  units?: Units;
  /** Full calculation runner (default: the worker client). */
  calculate?: typeof runCalculation;
  /** Off-thread solver (workers/solveClient). Null / absent: every change solves inline, synchronously. */
  solver?: Solver | null;
  /** Autosave retry delays after a failed save (ms); the last one repeats. */
  saveRetryDelays?: readonly number[];
  /** Room intent providers (default: demo → the server agent → rules). */
  intentProviders?: readonly RoomIntentProvider[];
  /**
   * Opening a never-saved demo room shows its drafted proposal as open suggestions (Keep / Discard). Default false:
   * every never-saved room, demo or not, opens empty (the v2 start mockup), and Propose drafts it.
   */
  demoProposalOnOpen?: boolean;
}

export const SAVE_RETRY_DELAYS_MS = [2000, 5000, 15000, 30000] as const;

/**
 * Products the ranker may choose from for the open project. The demo project keeps the core demo catalogue
 * (`asProject`, the reference behaviour) after its uploaded products; every other project offers only what was
 * uploaded to it (an empty library leaves just the generic stand-ins).
 */
export function productCatalog(s: Pick<StudioData, 'project' | 'projectProducts'>): readonly StudioProduct[] {
  return s.project?.name === DEMO_PROJECT_NAME ? [...s.projectProducts, ...asProject()] : s.projectProducts;
}

/** The full calculation when it is complete and matches the open design's revision, else null. */
export function freshCalc(s: Pick<StudioData, 'calcResult' | 'revision'>): CalcResult | null {
  const r = s.calcResult;
  return r && !r.aborted && s.revision <= r.revision ? r : null;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Readable text for a failed request: network failures and server errors say what happened and that retry works. */
export function errorText(doing: string, e: unknown): string {
  const m = message(e);
  if (e instanceof ApiError) {
    if (e.status === 401) return `${doing} failed: the server needs an access token.`;
    if (e.status >= 500) return `${doing} failed: the server had a problem (${m}).`;
    return `${doing} failed: ${m}`;
  }
  if (e instanceof TypeError || /fetch|network/i.test(m)) return `${doing} failed: the server could not be reached.`;
  return m;
}

export const initialData = (units: Units = 'imperial'): StudioData => ({
  screen: 'home',
  units,
  busy: null,
  error: null,
  canRetry: false,
  projects: [],
  project: null,
  rooms: [],
  roomId: null,
  design: null,
  revision: 0,
  serverRevision: 0,
  savedRevision: 0,
  save: 'idle',
  saveRetryAt: null,
  estimates: {},
  power: null,
  estimateRevision: -1,
  solving: false,
  calcStale: false,
  calcResult: null,
  calcRunning: false,
  calcProgress: 0,
  calcError: null,
  calcMs: null,
  projectProducts: [],
  productsProjectId: null,
  advising: false,
  aiIssue: null,
  notice: null,
  canUndo: false,
  canRedo: false,
  selectedIntentId: null,
  selectedFixtureId: null,
  tool: 'Select',
  overlay: 'none',
  viewMode: '2d',
  hoverIntentId: null,
  resultsOpen: false,
  toast: null,
  describing: false,
  proposing: false,
  suggestionSource: null,
  rationale: {},
  step: 'intent',
  brief: null,
  briefDirty: false,
  drafting: false,
  briefZones: [],
  highlightIntentIds: null,
});

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const clampN = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Sanitise a behaviour patch: clamp numbers to their documented ranges, drop values that are not allowed. */
export function sanitizeBehavior(patch: BehaviorPatch): Partial<IntentBehavior> {
  const out: Partial<IntentBehavior> = {};
  const has = (k: keyof BehaviorPatch) => Object.prototype.hasOwnProperty.call(patch, k);
  const optional = (k: 'mountingHeight' | 'keepDimMargin' | 'wallOffset' | 'aimAngle', lo: number, hi: number) => {
    if (!has(k)) return;
    const v = patch[k];
    if (v === null) out[k] = null;
    else if (finite(v)) out[k] = clampN(v, lo, hi);
  };
  if (has('density') && finite(patch.density)) out.density = clampN(patch.density, DENSITY_MIN, DENSITY_MAX);
  if (has('pattern') && (patch.pattern === null || (PATTERNS as readonly string[]).includes(patch.pattern as string)))
    out.pattern = patch.pattern ?? null;
  if (has('quantity')) {
    if (patch.quantity === null) out.quantity = null;
    else if (finite(patch.quantity)) out.quantity = clampN(Math.round(patch.quantity), 1, 300);
  }
  if (has('cct') && (patch.cct === undefined || (CCT_VALUES as readonly number[]).includes(patch.cct)))
    out.cct = patch.cct;
  optional('mountingHeight', 1, 60);
  optional('keepDimMargin', 0, 20);
  optional('wallOffset', 0, 20);
  optional('aimAngle', -90, 90);
  if (has('alignToCeilingGrid') && typeof patch.alignToCeilingGrid === 'boolean')
    out.alignToCeilingGrid = patch.alignToCeilingGrid;
  return out;
}

/** A designer target: bounds finite, 0–200 fc, min ≤ avg ≤ max; null when inconsistent. */
export function sanitizeTarget(t: TargetRange): TargetRange | null {
  const b = (v: number | null): number | null | undefined =>
    v === null ? null : finite(v) && v >= 0 ? Math.min(v, TARGET_MAX_FC) : undefined;
  const minimum = b(t.minimum);
  const average = b(t.average);
  const maximum = b(t.maximum);
  if (minimum === undefined || average === undefined || maximum === undefined) return null;
  if (minimum !== null && average !== null && minimum > average) return null;
  if (average !== null && maximum !== null && average > maximum) return null;
  if (minimum !== null && maximum !== null && minimum > maximum) return null;
  return { minimum, average, maximum };
}

/** The optional `suggestions` draft field for a save: present only while open suggestions have a known source. */
function suggestionMeta(s: Pick<StudioData, 'design' | 'suggestionSource' | 'rationale'>): DraftSuggestions | null {
  if (!s.design || s.suggestionSource === null) return null;
  const open = new Set(s.design.intents.filter((i) => i.isSuggestion).map((i) => i.id));
  if (open.size === 0) return null;
  const rationale: Record<string, string> = {};
  for (const [id, text] of Object.entries(s.rationale)) if (open.has(id)) rationale[id] = text;
  return { source: s.suggestionSource, rationale };
}

/**
 * A new target asks for a new layout: a hand-tuned zone (fixtures deleted or moved) goes back to the solver, which keeps
 * every fixture the designer moved (pinned) and fills the rest to the new target.
 */
function releaseForTarget(i: LightingIntent): void {
  if (!i.handTuned || i.isSuggestion) return;
  i.handTuned = false;
  if (i.product?.agentPicked && i.product.reason === HAND_TUNED_PACKAGE_REASON) i.product = null;
}

export function createStudioStore(deps: StoreDeps): StudioStore {
  const { api } = deps;
  const now = deps.now ?? (() => Date.now());
  const estimateDelay = deps.estimateDelay ?? ESTIMATE_DELAY_MS;
  const saveDelay = deps.saveDelay ?? SAVE_DELAY_MS;
  const history = new History();
  const calcRunner = deps.calculate ?? runCalculation;
  let calcRun: CalcRun | null = null;

  let token = 0; // bumps whenever the open room changes; stale async results are dropped
  /** The room intent the open proposal drafted; `keepProposal` applies it, a new proposal or leaving the room drops it. */
  let pendingBrief: RoomIntentDraft | null = null;
  let estimateTimer: ReturnType<typeof setTimeout> | null = null;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let saving: Promise<void> | null = null;
  let saveAgain = false;
  let advising: Promise<void> = Promise.resolve();
  const solver = deps.solver ?? null;
  const retryDelays = deps.saveRetryDelays ?? SAVE_RETRY_DELAYS_MS;
  let saveFailures = 0;
  let lastFailed: (() => Promise<unknown>) | null = null;
  /** Latest revision sent to the solver; replies for older revisions are dropped. */
  let solveRevision = -1;
  let solveWaiters: (() => void)[] = [];
  const solveSettled = (): Promise<void> =>
    solver && solveRevision >= 0 ? new Promise<void>((r) => solveWaiters.push(r)) : Promise.resolve();
  const releaseSolveWaiters = () => {
    solveRevision = -1;
    const w = solveWaiters;
    solveWaiters = [];
    for (const f of w) f();
  };

  return createStore<StudioState>()((set, get) => {
    const historyFlags = () => ({ canUndo: history.canUndo, canRedo: history.canRedo });
    /** Selection that still exists in `design` (fixture ids change when an intent is re-laid). */
    const prunedSelection = (design: RoomDesign) => {
      const { selectedIntentId: id, selectedFixtureId: fid } = get();
      const i = id === null ? undefined : design.intents.find((x) => x.id === id);
      if (!i) return { selectedIntentId: null, selectedFixtureId: null };
      return {
        selectedIntentId: i.id,
        selectedFixtureId: fid !== null && i.fixtures.some((f) => f.id === fid) ? fid : null,
      };
    };

    /** calcStale for a design at `revision`. */
    const staleAt = (revision: number): boolean => {
      const r = get().calcResult;
      return r !== null && revision > r.revision;
    };
    const stopCalc = () => {
      calcRun?.cancel();
      calcRun = null;
    };

    const clearTimers = () => {
      if (estimateTimer) clearTimeout(estimateTimer);
      if (saveTimer) clearTimeout(saveTimer);
      estimateTimer = saveTimer = null;
    };

    // ---- estimate ------------------------------------------------------------------------------------------------
    const runEstimate = () => {
      if (estimateTimer) clearTimeout(estimateTimer);
      estimateTimer = null;
      const s = get();
      if (!s.design || s.solving) return; // a pending worker solve brings its own estimate
      const r = estimateDesign(s.design);
      set({ estimates: r.estimates, power: r.power, estimateRevision: s.revision });
    };
    const scheduleEstimate = () => {
      if (estimateTimer) clearTimeout(estimateTimer);
      estimateTimer = setTimeout(runEstimate, estimateDelay);
    };

    // ---- autosave ------------------------------------------------------------------------------------------------
    const reloadAfterConflict = async (tok: number) => {
      const s = get();
      if (!s.roomId || !s.design) return;
      const dv = await api.getDesign(s.roomId);
      if (tok !== token) return;
      history.clear();
      releaseSolveWaiters();
      const revision = get().revision + 1;
      const design = solveDesign(
        { room: s.design.room, intents: dv.intents, removedExisting: dv.removedExisting },
        revision,
      );
      set({
        design,
        revision,
        savedRevision: revision,
        serverRevision: dv.revision,
        save: 'conflict',
        solving: false,
        notice: conflictNotice(dv.revision),
        calcStale: staleAt(revision),
        ...historyFlags(),
        ...prunedSelection(design),
      });
      scheduleEstimate();
    };

    const saveNow = async (): Promise<void> => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      if (saving) {
        saveAgain = true;
        return saving;
      }
      if (get().solving) {
        // never save a provisional design: save once the pending solve has been applied
        const tok0 = token;
        await solveSettled();
        if (tok0 !== token) return;
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = null;
        if (saving) {
          saveAgain = true;
          return saving;
        }
      }
      const s = get();
      if (!s.roomId || !s.design || (s.revision === s.savedRevision && !s.briefDirty)) return;
      const tok = token;
      const rev = s.revision;
      const roomId = s.roomId;
      set({ save: 'saving' });
      saving = (async () => {
        try {
          const r = await api.putDesign(roomId, {
            revision: s.serverRevision,
            intents: slimIntents(s.design!.intents),
            removedExisting: [...s.design!.removedExisting],
            suggestions: suggestionMeta(s),
            brief: s.brief,
          });
          if (tok !== token) return;
          if (r.ok) {
            saveFailures = 0;
            const wasError = get().save === 'error' || get().saveRetryAt !== null;
            set({
              serverRevision: r.revision,
              savedRevision: rev,
              briefDirty: get().brief === s.brief ? false : get().briefDirty,
              save: get().revision === rev ? 'saved' : 'pending',
              saveRetryAt: null,
              ...(wasError && get().notice?.startsWith(SAVE_FAILED_PREFIX) ? { notice: null } : {}),
            });
          } else await reloadAfterConflict(tok);
        } catch (e) {
          if (tok !== token) return;
          // keep the local design; retry with backoff (an edit or "Retry now" saves sooner)
          const delay = retryDelays[Math.min(saveFailures, retryDelays.length - 1)] ?? 30000;
          saveFailures++;
          set({
            save: 'error',
            saveRetryAt: now() + delay,
            notice: `${SAVE_FAILED_PREFIX} ${message(e)}. Your changes are kept here; retrying in ${Math.round(delay / 1000)} s.`,
          });
          if (saveTimer) clearTimeout(saveTimer);
          saveTimer = setTimeout(() => void saveNow(), delay);
        }
      })();
      try {
        await saving;
      } finally {
        saving = null;
      }
      if (saveAgain && tok === token) {
        saveAgain = false;
        await saveNow();
      }
    };
    const scheduleSave = () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void saveNow(), saveDelay);
    };

    // ---- the change pipeline --------------------------------------------------------------------------------------
    /** Solve a new intent list, bump the revision, then debounce estimate and save. */
    const settle = (next: Snapshot) => {
      const s = get();
      if (!s.design) return;
      const revision = s.revision + 1;
      if (solver) return settleAsync(next, revision);
      const design = solveDesign({ room: s.design.room, ...next }, revision, s.design);
      design.calculation = s.design.calculation; // the snapshot keeps its own revision (stale from now on)
      set({
        design,
        revision,
        save: 'pending',
        calcStale: staleAt(revision),
        ...historyFlags(),
        ...prunedSelection(design),
      });
      scheduleEstimate();
      scheduleSave();
    };

    /** Worker path: show the provisional design now, apply the solver's reply if it is still the latest revision. */
    const settleAsync = (next: Snapshot, revision: number) => {
      const s = get();
      if (!s.design || !solver) return;
      const input = { room: s.design.room, intents: next.intents, removedExisting: next.removedExisting };
      const request = solveRequest(input, revision, s.design);
      const shown = provisionalDesign(input, revision, s.design);
      shown.calculation = s.design.calculation;
      const tok = token;
      solveRevision = revision;
      set({
        design: shown,
        revision,
        solving: true,
        save: 'pending',
        calcStale: staleAt(revision),
        ...historyFlags(),
        ...prunedSelection(shown),
      });
      scheduleSave();
      solver.solve(request).then(
        (reply) => {
          if (!reply || tok !== token || solveRevision !== revision || get().revision !== revision) return;
          const design = adoptSolved(reply);
          design.calculation = get().design?.calculation ?? null;
          set({
            design,
            solving: false,
            estimates: reply.estimate.estimates,
            power: reply.estimate.power,
            estimateRevision: revision,
            ...prunedSelection(design),
          });
          releaseSolveWaiters();
        },
        (e: unknown) => {
          if (tok !== token || solveRevision !== revision) return;
          set({ solving: false, notice: `The layout could not be solved: ${message(e)}` });
          releaseSolveWaiters();
        },
      );
    };

    /** Apply a designer change: undo snapshot (coalesced by key) → solve → … */
    const change = (key: string | null, mutate: (draft: Snapshot) => boolean | void): boolean => {
      const s = get();
      if (!s.design) return false;
      const draft: Snapshot = {
        intents: cloneIntents(s.design.intents),
        removedExisting: [...s.design.removedExisting],
      };
      if (mutate(draft) === false) return false;
      history.record(snapshotOf(s.design), key, now());
      settle(draft);
      return true;
    };

    // ---- advice --------------------------------------------------------------------------------------------------
    const applyAdviceList = (list: readonly IntentAdvice[]) => {
      const s = get();
      if (!s.design) return;
      const byId = new Map(list.map((a) => [a.intentId, a]));
      let resolve = false;
      let changed = false;
      const next = s.design.intents.map((i) => {
        const a = byId.get(i.id);
        if (!a || i.isSuggestion) return i;
        const n = applyAdviceWithCct(i, a);
        const solverInputs = !targetEquals(n.target, i.target) || !planeEquals(n.plane, i.plane);
        if (
          !solverInputs &&
          n.label === i.label &&
          n.targetReason === i.targetReason &&
          n.behavior.cct === i.behavior.cct &&
          n.cctSuggested === i.cctSuggested
        )
          return i;
        changed = true;
        resolve ||= solverInputs;
        return n;
      });
      if (!changed) return;
      if (resolve || s.solving) {
        // (a pending worker solve would be dropped by the revision bump below, so re-solve instead)
        settle({ intents: next, removedExisting: s.design.removedExisting });
        return;
      }
      // label / reason / CCT only: no re-solve; keep the solved fixtures and the settled packages
      const room = s.design.room;
      const intents = next.map((n, k) => replaceIntent(room, s.design!.intents[k] as LightingIntent, n));
      set({
        design: { ...s.design, intents, revision: s.revision + 1 },
        revision: s.revision + 1,
        save: 'pending',
        calcStale: staleAt(s.revision + 1),
      });
      scheduleEstimate();
      scheduleSave();
    };

    const adviseIntents = (ids: readonly string[]) => {
      const s = get();
      if (!s.design || ids.length === 0) return;
      const tok = token;
      const wanted = new Set(ids);
      const accepted = s.design.intents.filter((i) => !i.isSuggestion);
      const ordered = [...accepted.filter((i) => wanted.has(i.id)), ...accepted.filter((i) => !wanted.has(i.id))];
      const room = s.design.room;
      const body = { room, intents: slimIntents(ordered), ...(s.project ? { projectId: s.project.id } : {}) };
      set({ advising: true });
      const run = (async () => {
        let advice: IntentAdvice[];
        let issue: string | null;
        try {
          const r = await api.advise(body);
          advice = r.result;
          issue = r.lastIssue ?? null;
        } catch {
          advice = fallbackAi.advise(room, ordered);
          issue = OFFLINE_ISSUE;
        }
        if (tok !== token) return;
        // advice compares with the solved intents (the solver fills inferred fields): wait for a pending solve
        if (get().solving) await solveSettled();
        if (tok !== token) return;
        set({ aiIssue: issue, advising: false });
        applyAdviceList(advice.filter((a) => wanted.has(a.intentId)));
      })();
      advising = advising.then(() => run);
    };

    // ---- AI calls shared by describe, suggestDesign and proposeFromPrompt ------------------------------------------
    /** Free text → interpreted intents (untrusted; callers re-check them). Offline → the core interpreter. */
    const interpretText = async (
      room: StudioRoom,
      text: string,
      projectId: string | undefined,
    ): Promise<{ list: LightingIntent[]; source: AiSource; issue: string | null }> => {
      try {
        const r = await api.interpret({ room, text: text.slice(0, 4000), ...(projectId ? { projectId } : {}) });
        return { list: r.result, source: r.source, issue: r.lastIssue ?? null };
      } catch {
        return { list: interpret(room, text), source: 'rules', issue: OFFLINE_ISSUE };
      }
    };

    /** /api/ai/propose → checked open suggestions with the agent's rationale. Offline / rules → the core seed. */
    const proposeList = async (
      room: StudioRoom,
      accepted: readonly LightingIntent[],
      projectId: string | undefined,
    ): Promise<{
      list: LightingIntent[];
      source: AiSource;
      issue: string | null;
      rationale: Record<string, string>;
    }> => {
      const current = accepted.map((i) => ({
        id: i.id,
        kind: i.kind,
        label: i.label,
        wallIndex: i.wallIndex,
        objectIndex: i.objectIndex,
      }));
      let list: LightingIntent[];
      let source: AiSource;
      let issue: string | null;
      try {
        const r = await api.propose({ room, intents: current, ...(projectId ? { projectId } : {}) });
        source = r.source;
        issue = r.lastIssue ?? null;
        list = r.result;
      } catch {
        source = 'rules';
        issue = OFFLINE_ISSUE;
        list = [];
      }
      // the rules fallback is the core seed: rebuild it locally (deterministic) so its own trace is kept
      if (source === 'rules') list = seed(room);
      const fresh = acceptProposed(room, list, accepted);
      const rationale: Record<string, string> = {};
      for (const i of fresh) {
        const line = i.trace.find((t) => t.startsWith('Agent: '));
        if (line && source === 'ai') rationale[i.id] = line;
      }
      return { list: fresh, source, issue, rationale };
    };

    // ---- navigation helpers --------------------------------------------------------------------------------------
    const leaveRoom = async () => {
      if (get().roomId) {
        await get().flush();
        token++;
        clearTimers();
        history.clear();
      }
      releaseSolveWaiters();
      saveFailures = 0;
      pendingBrief = null;
      stopCalc();
      set({
        roomId: null,
        design: null,
        estimates: {},
        power: null,
        estimateRevision: -1,
        revision: 0,
        savedRevision: 0,
        serverRevision: 0,
        save: 'idle',
        saveRetryAt: null,
        solving: false,
        notice: null,
        selectedIntentId: null,
        selectedFixtureId: null,
        brief: null,
        briefDirty: false,
        drafting: false,
        briefZones: [],
        highlightIntentIds: null,
        tool: 'Select',
        describing: false,
        proposing: false,
        suggestionSource: null,
        rationale: {},
        calcStale: false,
        calcResult: null,
        calcRunning: false,
        calcProgress: 0,
        calcError: null,
        calcMs: null,
        ...historyFlags(),
      });
    };

    const guard = async <T>(busy: string, fn: () => Promise<T>, retry?: () => Promise<unknown>): Promise<T | null> => {
      set({ busy, error: null, canRetry: false });
      lastFailed = null;
      try {
        return await fn();
      } catch (e) {
        lastFailed = retry ?? (() => guard(busy, fn));
        set({ error: errorText(busy, e), canRetry: true });
        return null;
      } finally {
        set({ busy: null });
      }
    };

    const loadRooms = async (projectId: string) => set({ rooms: await api.listRooms(projectId) });
    const loadProducts = async (projectId: string) => {
      if (!api.listProducts) return set({ projectProducts: [], productsProjectId: projectId });
      try {
        const products = await api.listProducts(projectId);
        set({ projectProducts: products, productsProjectId: projectId });
      } catch {
        // the library is an enhancement: without it the ranker still has the generic stand-ins
        set({ projectProducts: [], productsProjectId: projectId });
      }
    };

    return {
      ...initialData(deps.units),

      loadProjects: async () => {
        await guard('Loading projects', async () => set({ projects: await api.listProjects() }));
      },

      createProject: (name) =>
        guard('Creating project', async () => {
          const p = await api.createProject(name);
          set({ projects: [...get().projects, p] });
          return p;
        }),

      openProject: async (id) => {
        await leaveRoom();
        await guard('Opening project', async () => {
          const projects = get().projects.length ? get().projects : await api.listProjects();
          const project = projects.find((p) => p.id === id) ?? null;
          if (!project) throw new Error('That project no longer exists.');
          await Promise.all([loadRooms(id), get().productsProjectId === id ? null : loadProducts(id)]);
          set({ projects, project, screen: 'project' });
        });
      },

      goHome: async () => {
        await leaveRoom();
        set({ screen: 'home', project: null, rooms: [] });
        await get().loadProjects();
      },

      backToProject: async () => {
        await leaveRoom();
        const p = get().project;
        if (!p) return get().goHome();
        set({ screen: 'project' });
        await guard('Loading rooms', () => loadRooms(p.id));
      },

      openDemo: async (name) => {
        const roomId = await guard(
          'Creating the demo rooms',
          async () => {
            const projects = await api.listProjects();
            let project = projects.find((p) => p.name === DEMO_PROJECT_NAME) ?? null;
            let rooms = project ? await api.listRooms(project.id) : [];
            if (!project) {
              project = await api.createProject(DEMO_PROJECT_NAME);
              projects.push(project);
            }
            for (const n of DEMO_ROOM_NAMES) {
              const room = demoRoom(n);
              if (rooms.some((r) => r.label === room.label)) continue;
              try {
                await api.createRoom(project.id, room);
              } catch (e) {
                // the demo room id is taken (another demo project): let the server assign a fresh one
                if (!(e instanceof ApiError && e.status === 409)) throw e;
                await api.createRoom(project.id, { ...room, id: EMPTY_UUID });
              }
            }
            rooms = await api.listRooms(project.id);
            set({ projects, project, rooms });
            const label = demoRoom(name).label;
            const target = rooms.find((r) => r.label === label);
            if (!target) throw new Error(`Demo room "${label}" was not created.`);
            return target.id;
          },
          () => get().openDemo(name),
        );
        if (roomId) await get().openRoom(roomId);
      },

      addRoom: (room, sourceAssetId) =>
        guard('Creating room', async () => {
          const p = get().project;
          if (!p) throw new Error('Open a project first.');
          const created = await api.createRoom(p.id, room, sourceAssetId);
          await loadRooms(p.id);
          return get().rooms.find((r) => r.id === created.id) ?? null;
        }),

      openRoom: async (roomId) => {
        await leaveRoom();
        const tok = ++token;
        await guard(
          'Opening room',
          async () => {
            const [rv, dv] = await Promise.all([api.getRoom(roomId), api.getDesign(roomId)]);
            if (tok !== token) return;
            // v2: a never-saved room opens empty (no seed suggestions): the designer prompts or draws
            const fresh = dv.revision === 0 && dv.intents.length === 0;
            const intents = dv.intents;
            const meta = fresh ? null : (dv.suggestions ?? null);
            const design = solveDesign({ room: rv.room, intents, removedExisting: dv.removedExisting }, 0);
            set({
              screen: 'room',
              roomId,
              design,
              revision: 0,
              savedRevision: 0,
              serverRevision: dv.revision,
              save: 'idle',
              estimates: {},
              power: null,
              estimateRevision: -1,
              calcStale: false,
              notice: null,
              suggestionSource: meta?.source ?? null,
              rationale: meta ? { ...meta.rationale } : {},
              brief: fitDraftBrief(dv),
              briefDirty: false,
              step: intents.some((i) => !i.isSuggestion) ? 'zones' : 'intent',
              highlightIntentIds: null,
              ...historyFlags(),
            });
            if (!get().project || get().project?.id !== rv.projectId) {
              const projects = get().projects.length ? get().projects : await api.listProjects();
              set({ projects, project: projects.find((p) => p.id === rv.projectId) ?? null });
            }
            if (get().productsProjectId !== rv.projectId) await loadProducts(rv.projectId);
            runEstimate();
            // the room intent is drafted when the designer proposes (no draft on open, so nothing unseen is saved)
            if (fresh && deps.demoProposalOnOpen && demoDraft(rv.room)) await get().proposeFromPrompt('');
          },
          () => get().openRoom(roomId),
        );
      },

      accept: (id) => {
        const room = get().design?.room;
        if (!room) return;
        const ok = change(null, (d) => {
          const i = d.intents.find((x) => x.id === id);
          if (!i || !i.isSuggestion) return false;
          i.isSuggestion = false;
          Object.assign(i, withDefaultCct(room, i));
        });
        if (!ok) return;
        // the added zone opens, wherever it was added from
        set({ selectedIntentId: id, selectedFixtureId: null });
        adviseIntents([id]);
      },

      acceptAll: () => {
        const room = get().design?.room;
        if (!room) return;
        const ids: string[] = [];
        change(null, (d) => {
          for (const i of d.intents)
            if (i.isSuggestion) {
              i.isSuggestion = false;
              Object.assign(i, withDefaultCct(room, i));
              ids.push(i.id);
            }
          return ids.length > 0;
        });
        adviseIntents(ids);
      },

      dismiss: (id) => {
        const gone = get().design?.intents.find((x) => x.id === id && x.isSuggestion);
        change(null, (d) => {
          const k = d.intents.findIndex((x) => x.id === id && x.isSuggestion);
          if (k < 0) return false;
          d.intents.splice(k, 1);
        });
        if (!gone || get().design?.intents.some((x) => x.id === id)) return;
        const s = get();
        set({
          toast: { text: `Dismissed “${gone.label}”`, undo: true, at: Date.now() },
          ...(s.selectedIntentId === id ? { selectedIntentId: null, selectedFixtureId: null } : {}),
          ...(s.hoverIntentId === id ? { hoverIntentId: null } : {}),
        });
      },

      removeIntent: (id) => {
        const gone = get().design?.intents.find((x) => x.id === id);
        change(null, (d) => {
          const k = d.intents.findIndex((x) => x.id === id);
          if (k < 0) return false;
          d.intents.splice(k, 1);
        });
        if (!gone || get().design?.intents.some((x) => x.id === id)) return;
        const s = get();
        set({
          toast: { text: `Deleted “${gone.label}”`, undo: true, at: Date.now() },
          ...(s.selectedIntentId === id ? { selectedIntentId: null, selectedFixtureId: null } : {}),
          ...(s.hoverIntentId === id ? { hoverIntentId: null } : {}),
        });
      },

      editIntent: (id, edit) => {
        const key =
          edit.field === 'behavior'
            ? `${id}:behavior.${Object.keys(edit.value).sort().join(',')}`
            : `${id}:${edit.field}`;
        change(key, (d) => {
          const i = d.intents.find((x) => x.id === id);
          if (!i) return false;
          switch (edit.field) {
            case 'label':
              if (i.label === edit.value && !i.labelSuggested) return false;
              i.label = edit.value;
              i.labelSuggested = false;
              break;
            case 'target':
              i.target = { ...edit.value };
              i.targetEdited = true;
              break;
            case 'targetReason':
              i.targetReason = edit.value;
              i.targetEdited = true;
              break;
            case 'plane':
              i.plane = { ...edit.value, inferred: false };
              break;
            case 'behavior':
              i.behavior = { ...i.behavior, ...edit.value };
              if (Object.prototype.hasOwnProperty.call(edit.value, 'cct')) {
                if (edit.value.cct === undefined) {
                  // "Automatic": back to the suggested default (advice may refine it again)
                  delete i.cctSuggested;
                  Object.assign(i, withDefaultCct(get().design!.room, i));
                } else i.cctSuggested = false;
              }
              break;
          }
        });
      },

      paintIntent: (kind, target, opts) => {
        const s = get();
        if (!s.design) return null;
        const painted = paintedIntent(s.design.room, kind, target, new Set(s.design.intents.map((i) => i.id)));
        if (!painted) return null;
        const intent = withDefaultCct(s.design.room, painted);
        const label = opts?.label?.trim().slice(0, 40);
        if (label) {
          intent.label = label;
          intent.labelSuggested = false;
        }
        const t = opts?.target ? sanitizeTarget(opts.target) : null;
        if (t) {
          intent.target = t;
          intent.targetEdited = true;
        }
        if (!change(null, (d) => void d.intents.push(intent))) return null;
        set({ selectedIntentId: intent.id, selectedFixtureId: null });
        adviseIntents([intent.id]);
        return intent.id;
      },

      moveFixture: (intentId, fixtureId, center) => {
        if (!finite(center.x) || !finite(center.y)) return false;
        const ok = change(null, (d) => {
          const i = d.intents.find((x) => x.id === intentId);
          const f = i?.fixtures.find((x) => x.id === fixtureId);
          if (!i || !f || i.isSuggestion) return false;
          const current = get().design!;
          const solved = current.intents.find((x) => x.id === intentId)!;
          const snapped = snapFixtureCenter(current.room, solved, center, f);
          if (f.center.x === snapped.x && f.center.y === snapped.y && f.pinned && i.handTuned) return false;
          f.center = { x: snapped.x, y: snapped.y };
          f.pinned = true;
          if (!i.handTuned && i.product === null) {
            // persist the settled package: after a reload the solver (which skips hand-tuned intents) cannot recover it
            const pkg = structuredClone(productOf(get().design!.room, solved));
            i.product = { product: pkg, agentPicked: true, reason: HAND_TUNED_PACKAGE_REASON, alternatives: [] };
          }
          i.handTuned = true;
        });
        if (ok) set({ selectedIntentId: intentId, selectedFixtureId: fixtureId });
        return ok;
      },

      removeFixture: (intentId, fixtureId) => {
        const ok = change(null, (d) => {
          const i = d.intents.find((x) => x.id === intentId && !x.isSuggestion);
          const index = i?.fixtures.findIndex((f) => f.id === fixtureId) ?? -1;
          if (!i || index < 0) return false;
          if (!i.handTuned && i.product === null) {
            const solved = get().design!.intents.find((x) => x.id === intentId)!;
            i.product = {
              product: structuredClone(productOf(get().design!.room, solved)),
              agentPicked: true,
              reason: HAND_TUNED_PACKAGE_REASON,
              alternatives: [],
            };
          }
          i.fixtures.splice(index, 1);
          i.handTuned = true;
        });
        if (ok) set({ selectedIntentId: intentId, selectedFixtureId: null });
        return ok;
      },

      mergeOverlappingIntents: (intentId) => {
        const design = get().design;
        const preview = design && mergeOverlappingPreview(design, intentId);
        if (!design || !preview) return false;
        const ok = change(null, (d) => {
          const selected = d.intents.find((i) => i.id === intentId)!;
          const others = d.intents.filter((i) => i.id !== intentId && preview.intentIds.includes(i.id));
          const fixtures = [selected, ...others]
            .flatMap((i) => i.fixtures)
            .sort((a, b) => Number(b.pinned) - Number(a.pinned));
          selected.fixtures = [];
          for (const f of fixtures) {
            if (
              selected.fixtures.some(
                (kept) =>
                  Math.hypot(kept.center.x - f.center.x, kept.center.y - f.center.y) < 0.3 &&
                  Math.abs(kept.height - f.height) < 0.5,
              )
            )
              continue;
            selected.fixtures.push({ ...f, intentId });
          }
          if (!selected.handTuned && selected.product === null) {
            const original = design.intents.find((i) => i.id === intentId)!;
            selected.product = {
              product: structuredClone(productOf(design.room, original)),
              agentPicked: true,
              reason: HAND_TUNED_PACKAGE_REASON,
              alternatives: [],
            };
          }
          selected.region = preview.region;
          selected.handTuned = true;
          d.intents = d.intents.filter((i) => i.id === intentId || !preview.intentIds.includes(i.id));
        });
        if (ok) set({ selectedIntentId: intentId, selectedFixtureId: null });
        return ok;
      },

      releaseHandTuned: (intentId) =>
        change(null, (d) => {
          const i = d.intents.find((x) => x.id === intentId);
          if (!i || (!i.handTuned && !i.fixtures.some((f) => f.pinned))) return false;
          i.handTuned = false;
          for (const f of i.fixtures) f.pinned = false;
          if (i.product?.agentPicked && i.product.reason === HAND_TUNED_PACKAGE_REASON) i.product = null;
        }),

      setBehavior: (intentId, patch) => {
        const value = sanitizeBehavior(patch);
        if (Object.keys(value).length === 0) return;
        get().editIntent(intentId, { field: 'behavior', value });
      },

      setTarget: (intentId, target, reason) => {
        const t = sanitizeTarget(target);
        if (!t) return false;
        return change(`${intentId}:target`, (d) => {
          const i = d.intents.find((x) => x.id === intentId);
          if (!i) return false;
          i.target = t;
          if (reason !== undefined) i.targetReason = reason.slice(0, 90);
          i.targetEdited = true;
          // A new target asks for a new layout: a hand-tuned zone (fixtures deleted or moved) goes back to the solver,
          // which keeps every fixture the designer moved (pinned) and fills the rest, so deleted lights can come back.
          releaseForTarget(i);
        });
      },

      resetTarget: (intentId) => {
        const s = get();
        if (!s.design) return;
        const room = s.design.room;
        const ok = change(null, (d) => {
          const i = d.intents.find((x) => x.id === intentId);
          if (!i) return false;
          const ambient = i.kind === 'Accent' ? defaultTarget(room, 'Ambient', null, null).target.average : null;
          const t = defaultTarget(room, i.kind, i.objectIndex, ambient);
          i.target = { ...t.target };
          i.targetReason = t.reason;
          i.targetEdited = false;
          releaseForTarget(i);
        });
        if (ok) adviseIntents([intentId]);
      },

      setPlane: (intentId, plane) => {
        if (![plane.height, plane.bottom, plane.top].every(finite)) return;
        get().editIntent(intentId, { field: 'plane', value: plane });
      },

      setLabel: (intentId, label) => {
        const v = label.trim().slice(0, 40);
        if (v !== '') get().editIntent(intentId, { field: 'label', value: v });
      },

      setProduct: (intentId, product) => {
        change(`${intentId}:product`, (d) => {
          const i = d.intents.find((x) => x.id === intentId);
          if (!i) return false;
          i.product = product
            ? { product: structuredClone(product), agentPicked: false, reason: '', alternatives: [] }
            : null;
        });
      },

      setProductType: (intentId, family) => {
        const room = get().design?.room;
        if (!room) return;
        change(`${intentId}:product`, (d) => {
          const i = d.intents.find((x) => x.id === intentId);
          const nominal = nominalOfFamily(family);
          if (!i || !nominal || i.kind === 'KeepDim') return false;
          releaseForTarget(i);
          i.product =
            familyOfProduct(genericFor(i.kind, room)) === family
              ? null
              : { product: structuredClone(nominal), agentPicked: true, reason: TYPE_CHOSEN_REASON, alternatives: [] };
        });
      },

      describe: async (text) => {
        const s = get();
        const t = text.trim();
        if (!s.design || t === '') return [];
        const tok = token;
        const room = s.design.room;
        set({ describing: true });
        const { list, issue } = await interpretText(room, t, s.project?.id);
        if (tok !== token || !get().design) return [];
        set({ describing: false, aiIssue: issue });
        const added = acceptInterpreted(room, list, get().design!.intents).map((i) => withDefaultCct(room, i));
        if (added.length === 0) {
          set({ notice: `Nothing new to add from “${t.slice(0, 60)}”.` });
          return [];
        }
        change(null, (d) => void d.intents.push(...added));
        const ids = added.map((i) => i.id);
        set({ selectedIntentId: ids[0] ?? null, selectedFixtureId: null });
        adviseIntents(ids);
        return ids;
      },

      suggestDesign: async () => {
        const s = get();
        if (!s.design || s.proposing) return [];
        const tok = token;
        const room = s.design.room;
        set({ proposing: true });
        const r = await proposeList(
          room,
          s.design.intents.filter((i) => !i.isSuggestion),
          s.project?.id,
        );
        if (tok !== token || !get().design) return [];
        // accepted while the request ran: drop what is now accepted (same check as before, on the latest intents)
        const fresh = acceptProposed(
          room,
          r.list,
          get().design!.intents.filter((i) => !i.isSuggestion),
        );
        const rationale: Record<string, string> = {};
        for (const i of fresh) if (r.rationale[i.id]) rationale[i.id] = r.rationale[i.id]!;
        set({ proposing: false, aiIssue: r.issue, suggestionSource: r.source, rationale });
        const ids = fresh.map((i) => i.id);
        change(null, (d) => {
          d.intents = [...d.intents.filter((i) => !i.isSuggestion), ...fresh];
        });
        return ids;
      },

      proposeFromPrompt: async (text) => {
        const s = get();
        if (!s.design || s.proposing) return [];
        const t = cleanPrompt(text);
        const tok = token;
        const room = s.design.room;
        const projectId = s.project?.id;
        const acceptedNow = s.design.intents.filter((i) => !i.isSuggestion);
        const hasBase = acceptedNow.some((i) => i.kind === 'Ambient');
        const issues: (string | null)[] = [];
        let fresh: LightingIntent[] = [];
        let source: AiSource = 'rules';
        let rationale: Record<string, string> = {};
        let drafted: RoomIntentDraft | null = null;
        set({ proposing: true });
        try {
          if (!hasBase) {
            // 1. the room intent: providers (demo → agent → rules), then what the prompt itself states
            const providers = deps.intentProviders ?? defaultProviders(api, (issue) => void issues.push(issue));
            const d = await draftRoomIntent(providers, {
              room,
              intents: acceptedNow,
              ...(projectId ? { projectId } : {}),
            });
            if (tok !== token) return [];
            issues.push(d.issue);
            const own = get().brief;
            const draft = withPromptHints(
              own?.source === 'designer' ? { brief: own, zones: d.draft.zones } : d.draft,
              room,
              t,
            );
            // 2. candidate zones: a demo draft was written against the rules seed; anything else shapes the propose call
            const seeded: Awaited<ReturnType<typeof proposeList>> = {
              list: acceptProposed(room, seed(room), acceptedNow),
              source: 'rules',
              issue: null,
              rationale: {},
            };
            const cand = d.source === 'demo' ? seeded : await proposeList(room, acceptedNow, projectId);
            if (tok !== token) return [];
            issues.push(cand.issue);
            fresh = shapeProposal(room, cand.list, draft);
            source = cand.source;
            rationale = cand.rationale;
            // 3. zones the prompt names that the proposal does not cover yet
            if (t !== '') {
              const r = await interpretText(room, t, projectId);
              if (tok !== token) return [];
              issues.push(r.issue);
              const extra = asSuggestions(room, acceptInterpreted(room, r.list, [...acceptedNow, ...fresh]));
              fresh.push(...withoutSameZones(extra, [...acceptedNow, ...fresh]));
            }
            drafted = draft;
          } else if (t === '') {
            const cand = await proposeList(room, acceptedNow, projectId);
            if (tok !== token) return [];
            issues.push(cand.issue);
            fresh = cand.list;
            source = cand.source;
            rationale = cand.rationale;
          } else {
            const r = await interpretText(room, t, projectId);
            if (tok !== token) return [];
            issues.push(r.issue);
            fresh = asSuggestions(room, acceptInterpreted(room, r.list, acceptedNow));
            source = r.source;
          }
        } finally {
          if (tok === token) set({ proposing: false });
        }
        if (tok !== token || !get().design) return [];
        set({ aiIssue: issues.find((x) => x !== null && x !== undefined) ?? null });
        // accepted while the requests ran: keep the proposal off what is accepted now
        const before = new Set(acceptedNow.map((i) => i.id));
        const acceptedSince = get().design!.intents.filter((i) => !i.isSuggestion && !before.has(i.id));
        fresh = withoutSameZones(fresh, acceptedSince).slice(0, MAX_PROPOSAL);
        if (fresh.length === 0) {
          set({
            notice: t ? `Nothing new to propose from “${t.slice(0, 60)}”.` : 'Nothing new to propose for this room.',
          });
          return [];
        }
        pendingBrief = drafted;
        const ids = new Set(fresh.map((i) => i.id));
        const kept: Record<string, string> = {};
        for (const [id, line] of Object.entries(rationale)) if (ids.has(id)) kept[id] = line;
        set({ suggestionSource: source, rationale: kept });
        change(null, (d) => {
          d.intents = [...d.intents.filter((i) => !i.isSuggestion), ...fresh];
        });
        return [...ids];
      },

      keepProposal: () => {
        const s = get();
        if (!s.design) return [];
        const room = s.design.room;
        const ids: string[] = [];
        change(null, (d) => {
          for (const i of d.intents)
            if (i.isSuggestion) {
              i.isSuggestion = false;
              Object.assign(i, withDefaultCct(room, i));
              ids.push(i.id);
            }
          return ids.length > 0;
        });
        if (ids.length === 0) return [];
        const drafted = pendingBrief;
        pendingBrief = null;
        // the drafted room intent comes with the proposal (its base level / colour are already on the base intent)
        if (drafted && get().brief?.source !== 'designer')
          set({ brief: drafted.brief, briefZones: drafted.zones, briefDirty: true });
        adviseIntents(ids);
        return ids;
      },

      discardProposal: () => {
        const s = get();
        if (!s.design) return;
        const ok = change(null, (d) => {
          const n = d.intents.length;
          d.intents = d.intents.filter((i) => !i.isSuggestion);
          return d.intents.length < n;
        });
        // (the drafted room intent stays pending: undoing the discard and keeping still applies it)
        if (ok && s.hoverIntentId !== null && !get().design!.intents.some((i) => i.id === s.hoverIntentId))
          set({ hoverIntentId: null });
      },

      select: (intentId, fixtureId = null) => {
        const d = get().design;
        const i = intentId === null ? undefined : d?.intents.find((x) => x.id === intentId);
        set({
          selectedIntentId: i ? i.id : null,
          selectedFixtureId: i && fixtureId !== null && i.fixtures.some((f) => f.id === fixtureId) ? fixtureId : null,
          // v2: the table and the selection are independent (a table row selects its zone on the plan)
        });
      },
      setTool: (tool) => set({ tool }),
      setOverlay: (overlay) => set({ overlay }),
      setViewMode: (viewMode) => set({ viewMode }),
      dismissToast: () => set({ toast: null }),
      setResultsOpen: (resultsOpen) => set({ resultsOpen }),
      setHover: (hoverIntentId) => {
        if (get().hoverIntentId !== hoverIntentId) set({ hoverIntentId });
      },

      // ---- room intent and steps ---------------------------------------------------------------------------------
      setStep: (step) => {
        if (get().step === step) return;
        set({
          step,
          tool: 'Select',
          highlightIntentIds: null,
          // Check shows the room's heat; leaving it takes the plan back to zones
          ...(step === 'check'
            ? { overlay: 'heatmap' as Overlay }
            : get().step === 'check'
              ? { overlay: 'none' as Overlay }
              : {}),
        });
      },
      setHighlight: (highlightIntentIds) => set({ highlightIntentIds }),

      draftBrief: async (force = false) => {
        const s = get();
        if (!s.design || s.drafting) return s.brief;
        if (s.brief && s.brief.source === 'designer' && !force) return s.brief;
        const tok = token;
        set({ drafting: true });
        const providers =
          deps.intentProviders ?? defaultProviders(api, (issue) => tok === token && set({ aiIssue: issue }));
        const r = await draftRoomIntent(providers, {
          room: s.design.room,
          intents: s.design.intents,
          ...(s.project ? { projectId: s.project.id } : {}),
        });
        if (tok !== token || !get().design) return null;
        // a provider draft is saved with the next edit; only designer edits mark the brief dirty
        set({ drafting: false, brief: r.draft.brief, briefZones: r.draft.zones });
        return r.draft.brief;
      },

      setBrief: (patch) => {
        const s = get();
        if (!s.design || !s.brief) return;
        const clean: BriefPatch = {};
        if (patch.spaceType !== undefined) clean.spaceType = patch.spaceType.replace(/\s+/g, ' ').trim().slice(0, 60);
        if (patch.purpose !== undefined) clean.purpose = patch.purpose.replace(/\s+/g, ' ').trim().slice(0, 60);
        if (patch.cct !== undefined && (CCT_VALUES as readonly number[]).includes(patch.cct)) clean.cct = patch.cct;
        if (patch.level !== undefined && Number.isFinite(patch.level))
          clean.level = Math.min(TARGET_MAX_FC, Math.max(0, Math.round(patch.level * 10) / 10));
        if (patch.measuredAt !== undefined && Number.isFinite(patch.measuredAt))
          clean.measuredAt = Math.min(20, Math.max(0, patch.measuredAt));
        if (clean.spaceType === '') delete clean.spaceType;
        if (clean.purpose === '') delete clean.purpose;
        if (Object.keys(clean).length === 0) return;
        const brief: RoomBrief = { ...s.brief, ...clean, source: 'designer' };
        set({ brief, briefDirty: true });
        // the base light follows the brief: these are designer edits of the base intent (never overwritten by advice)
        const base = s.design.intents.find((i) => i.kind === 'Ambient' && !i.isSuggestion);
        if (base && (clean.level !== undefined || clean.cct !== undefined || clean.measuredAt !== undefined)) {
          change(`brief:${base.id}`, (d) => {
            const i = d.intents.find((x) => x.id === base.id);
            if (!i) return false;
            if (clean.level !== undefined) {
              i.target = targetForLevel('Ambient', clean.level, i.target);
              i.targetEdited = true;
              i.targetReason = `${clean.level} fc for ${brief.purpose} (room intent).`;
            }
            if (clean.cct !== undefined) {
              i.behavior = { ...i.behavior, cct: clean.cct };
              i.cctSuggested = false;
            }
            if (clean.measuredAt !== undefined && i.plane.kind === 'Horizontal')
              i.plane = { ...i.plane, height: clean.measuredAt, inferred: false, reason: 'Set in the room intent' };
          });
        } else scheduleSave();
      },

      applyBrief: () => {
        const s = get();
        if (!s.design || !s.brief) return [];
        const draft: RoomIntentDraft = {
          brief: s.brief,
          zones: s.briefZones.length ? s.briefZones : (demoDraft(s.design.room)?.zones ?? []),
        };
        const { intents, changed } = applyRoomIntent(s.design.room, s.design.intents, draft);
        if (changed.length === 0) return [];
        change(null, (d) => {
          d.intents = intents;
        });
        return changed;
      },

      undo: () => {
        const s = get();
        if (!s.design) return;
        const prev = history.undo(snapshotOf(s.design));
        if (prev) settle(prev);
      },

      redo: () => {
        const s = get();
        if (!s.design) return;
        const next = history.redo(snapshotOf(s.design), now());
        if (next) settle(next);
      },

      setUnits: (units) => set({ units }),
      dismissIssue: () => set({ aiIssue: null }),
      dismissNotice: () => set({ notice: null }),
      notify: (text) => set({ notice: text }),

      flush: async () => {
        await solveSettled();
        if (estimateTimer) runEstimate();
        await saveNow();
      },

      retryLast: async () => {
        const f = lastFailed;
        lastFailed = null;
        set({ error: null, canRetry: false });
        if (f) await f();
      },
      dismissError: () => {
        lastFailed = null;
        set({ error: null, canRetry: false });
      },

      retrySave: async () => {
        saveFailures = 0;
        await saveNow();
      },

      solveSettled,

      adviceSettled: () => advising,

      calculate: async () => {
        if (get().solving) {
          const tok0 = token;
          await solveSettled();
          if (tok0 !== token) return null;
        }
        const s = get();
        if (!s.design) return null;
        stopCalc();
        const tok = token;
        const design = s.design;
        const t0 = now();
        const run = calcRunner(
          design,
          (fraction) => {
            if (calcRun === run && tok === token) set({ calcProgress: fraction });
          },
          { productOf, onCrash: () => set({ notice: CALC_CRASH_NOTICE }) },
        );
        calcRun = run;
        set({ calcRunning: true, calcProgress: 0, calcError: null });
        try {
          const result = await run.promise;
          if (calcRun !== run || tok !== token) return null;
          calcRun = null;
          if (result.aborted) {
            set({ calcRunning: false, calcProgress: 0 });
            return result;
          }
          const cur = get().design!;
          const snapshot = toSnapshot(result, new Date(now()).toISOString());
          set({
            calcResult: result,
            calcRunning: false,
            calcProgress: 1,
            calcMs: now() - t0,
            calcStale: get().revision > result.revision,
            design: { ...cur, calculation: snapshot },
          });
          return result;
        } catch (e) {
          if (calcRun === run) calcRun = null;
          if (tok === token) set({ calcRunning: false, calcError: message(e) });
          return null;
        }
      },

      cancelCalculation: () => {
        if (!calcRun) return;
        stopCalc();
        set({ calcRunning: false, calcProgress: 0 });
      },

      setProjectProducts: (products, projectId) =>
        set({ projectProducts: [...products], productsProjectId: projectId ?? get().productsProjectId }),

      loadProjectProducts: (projectId) => loadProducts(projectId),
    };
  });
}
