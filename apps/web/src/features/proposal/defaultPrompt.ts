// The default prompt on a demo room: a short line from the demo's own brief, prefilled in the bar so a first press of
// Propose lays out the built-in rules' zones (the demo draft over the core seed). Pure.
import { demoDraft, type StudioRoom } from '@intent-studio/core';

/** The demo room's default prompt, e.g. "Cafeteria for social dining, from the built-in rules"; null for other rooms. */
export function defaultPrompt(room: StudioRoom | null | undefined): string | null {
  if (!room) return null;
  const d = demoDraft(room);
  if (!d) return null;
  const type = d.brief.spaceType.trim();
  if (type === '') return null;
  const head = type.charAt(0).toUpperCase() + type.slice(1);
  const purpose = d.brief.purpose.trim();
  return `${head}${purpose ? ` for ${purpose}` : ''}, from the built-in rules`;
}

/**
 * What a submit proposes from: the unedited default prompt stands for the room's own draft (the empty prompt, so the
 * proposal is exactly the rules zones, with nothing interpreted on top); any other text is proposed as typed.
 */
export function promptToPropose(text: string, fallback: string | null): string {
  return fallback !== null && text.trim() === fallback ? '' : text;
}
