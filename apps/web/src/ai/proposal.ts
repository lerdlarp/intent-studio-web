// The v2 proposal: one prompt ("what is this room for?") → open suggestions on the plan that the designer keeps or
// discards. These helpers are pure and deterministic; the store composes them with the existing AI calls (propose,
// interpret, the room intent providers), each of which keeps its own deterministic fallback.
//
// Nothing here places fixtures or computes illuminance: a proposal only edits intents, and the solver lays them out.
// The prompt is the designer's own words, but it is still read defensively (one line, capped, only known values used).
import {
  CCT_VALUES,
  ROOM_PURPOSES,
  applyRoomIntent,
  centroid,
  classOf,
  contains,
  intentKey,
  seed,
  withDefaultCct,
  type Cct,
  type LightingIntent,
  type RoomIntentDraft,
  type SpaceClass,
  type StudioRoom,
} from '@intent-studio/core';

/** Most open suggestions one proposal holds (the shaped room proposal plus what the prompt adds). */
export const MAX_PROPOSAL = 12;
/** Longest prompt read (characters). */
export const MAX_PROMPT = 4000;

// eslint-disable-next-line no-control-regex -- strips control characters from free text
const CONTROL = /[\u0000-\u001f\u007f]+/g;

/** The prompt as one line, capped; control characters become spaces. */
export function cleanPrompt(text: string): string {
  return text.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_PROMPT);
}

/** Colour words, most specific first ("very warm" before "warm", "neutral warm" before both). */
const CCT_WORDS: readonly [RegExp, Cct][] = [
  [/\bvery\s+warm\b/i, 2700],
  [/\bneutral[\s-]+warm\b/i, 3500],
  [/\bwarm\b/i, 3000],
  [/\bneutral\b/i, 4000],
  [/\b(cool|cold|crisp|daylight)\b/i, 5000],
];

export interface PromptHints {
  cct: Cct | null;
  purpose: string | null;
}

/**
 * What the prompt states about the room intent, read deterministically: a colour temperature (an allowed kelvin value
 * such as "3000K", else a colour word) and a purpose (one of the purposes the brief offers, the room's class first).
 */
export function promptHints(room: StudioRoom, text: string): PromptHints {
  const t = cleanPrompt(text);
  if (t === '') return { cct: null, purpose: null };
  let cct: Cct | null = null;
  const k = /\b(\d{4})\s*k\b/i.exec(t);
  const kelvin = k ? Number(k[1]) : NaN;
  if ((CCT_VALUES as readonly number[]).includes(kelvin)) cct = kelvin as Cct;
  else
    for (const [re, v] of CCT_WORDS)
      if (re.test(t)) {
        cct = v;
        break;
      }
  const lower = t.toLowerCase();
  const own = classOf(room);
  const classes = [own, ...(Object.keys(ROOM_PURPOSES) as SpaceClass[]).filter((c) => c !== own)];
  let purpose: string | null = null;
  for (const c of classes) {
    purpose = ROOM_PURPOSES[c].find((p) => lower.includes(p)) ?? null;
    if (purpose) break;
  }
  return { cct, purpose };
}

/** The draft with what the prompt states written over the drafted brief (the prompt is the designer's own words). */
export function withPromptHints(draft: RoomIntentDraft, room: StudioRoom, text: string): RoomIntentDraft {
  const h = promptHints(room, text);
  if (h.cct === null && h.purpose === null) return draft;
  return {
    brief: { ...draft.brief, ...(h.cct !== null ? { cct: h.cct } : {}), ...(h.purpose ? { purpose: h.purpose } : {}) },
    zones: draft.zones,
  };
}

/** Intents as open suggestions: no fixtures from before, a default CCT where none is set. */
export function asSuggestions(room: StudioRoom, intents: readonly LightingIntent[]): LightingIntent[] {
  return intents.map((i) => withDefaultCct(room, { ...structuredClone(i), isSuggestion: true, fixtures: [] }));
}

/**
 * The room proposal from candidate suggestions and a room intent draft (pure; returns copies, all open suggestions).
 * The draft shapes the candidates exactly as applying it would (core applyRoomIntent: the base gets the brief's level,
 * height and colour; each picked zone its label, level and demo layout), but nothing is accepted. When the draft picks
 * zones and at least one matched, the proposal is the base plus those zones (what the draft leaves out is left out);
 * otherwise every candidate stays, with the base shaped. A missing base is taken from the rules seed.
 */
export function shapeProposal(
  room: StudioRoom,
  candidates: readonly LightingIntent[],
  draft: RoomIntentDraft,
): LightingIntent[] {
  const list = candidates.map((i) => ({ ...structuredClone(i), isSuggestion: true }));
  if (!list.some((i) => i.kind === 'Ambient')) {
    const base = seed(room).find((i) => i.kind === 'Ambient');
    if (base && !list.some((i) => i.id === base.id)) list.unshift({ ...base, isSuggestion: true });
  }
  const { intents, changed } = applyRoomIntent(room, list, draft);
  const baseId = intents.find((i) => i.kind === 'Ambient')?.id ?? null;
  const zonesMatched = changed.filter((id) => id !== baseId).length;
  const picks = draft.zones.some((z) => z.accept) && zonesMatched > 0;
  const keep = new Set(changed);
  return asSuggestions(
    room,
    intents.filter((i) => !picks || keep.has(i.id)),
  );
}

/** Same zone, for a proposal: same kind on the same wall or object, the same key, or its centre inside the other. */
export function sameZone(a: LightingIntent, b: LightingIntent): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'Ambient') return true; // one base per room
  if (a.wallIndex !== null && a.wallIndex === b.wallIndex) return true;
  if (a.objectIndex !== null && a.objectIndex === b.objectIndex) return true;
  if (intentKey(a) === intentKey(b)) return true;
  const ca = a.region.length ? centroid(a.region) : null;
  const cb = b.region.length ? centroid(b.region) : null;
  return (ca !== null && contains(b.region, ca)) || (cb !== null && contains(a.region, cb));
}

/** `extra` without the zones `existing` already covers (and without repeats among themselves). */
export function withoutSameZones(
  extra: readonly LightingIntent[],
  existing: readonly LightingIntent[],
): LightingIntent[] {
  const out: LightingIntent[] = [];
  for (const i of extra) if (!existing.some((e) => sameZone(i, e)) && !out.some((o) => sameZone(i, o))) out.push(i);
  return out;
}
