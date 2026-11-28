// A new zone's kind, guessed from the name the designer types ("Exit path" → Path). A small keyword map, checked in
// priority order so a name with two hints takes the more specific one ("Feature wall" → WallWash). Pure.
import type { IntentKind } from '@intent-studio/core';

/** Keywords per kind, in priority order. A word matches a keyword exactly or as its plural (-s / -es). */
export const KIND_KEYWORDS: readonly (readonly [IntentKind, readonly string[]])[] = [
  ['KeepDim', ['dim', 'dark', 'screen', 'projector', 'projection']],
  ['Path', ['path', 'pathway', 'exit', 'egress', 'corridor', 'hallway', 'walkway', 'aisle', 'route', 'stair']],
  ['FeaturePendant', ['pendant', 'chandelier']],
  ['CeilingGlow', ['ceiling', 'cove', 'coffer', 'glow', 'uplight']],
  ['WallWash', ['wall', 'menu', 'wash', 'mural']],
  ['Accent', ['art', 'artwork', 'feature', 'accent', 'sculpture', 'display', 'spot', 'spotlight']],
  ['Task', ['task', 'counter', 'desk', 'workstation', 'bench', 'reception', 'servery', 'island', 'worktop']],
  ['Ambient', ['ambient', 'general', 'dining', 'seating', 'lounge']],
];

const words = (name: string): string[] => name.toLowerCase().match(/[a-z]+/g) ?? [];

const matches = (word: string, kw: string): boolean => word === kw || word === `${kw}s` || word === `${kw}es`;

/** The kind a name points to, or null when no keyword matches. */
export function matchKind(name: string): IntentKind | null {
  const ws = words(name);
  if (ws.length === 0) return null;
  for (const [kind, kws] of KIND_KEYWORDS) if (ws.some((w) => kws.some((kw) => matches(w, kw)))) return kind;
  return null;
}

/** The kind for a new zone named `name`: the keyword match, else `fallback` (the drawing tool's kind). */
export function guessKind(name: string, fallback: IntentKind = 'Ambient'): IntentKind {
  return matchKind(name) ?? fallback;
}
