import { describe, expect, it } from 'vitest';
import {
  DEMO_INTENTS,
  cafeteria,
  createIntent,
  makeSuggestion,
  office,
  p2,
  rulesDraft,
  seed,
  washRun,
} from '@intent-studio/core';
import {
  MAX_PROMPT,
  asSuggestions,
  cleanPrompt,
  promptHints,
  sameZone,
  shapeProposal,
  withPromptHints,
  withoutSameZones,
} from './proposal';

describe('prompt hints', () => {
  it('reads one line, capped', () => {
    expect(cleanPrompt('  a\n\tcafeteria\u0000 ')).toBe('a cafeteria');
    expect(cleanPrompt('x'.repeat(MAX_PROMPT + 10))).toHaveLength(MAX_PROMPT);
  });

  it('colour: an allowed kelvin value, else the most specific colour word', () => {
    const room = cafeteria();
    expect(promptHints(room, 'warm and bright').cct).toBe(3000);
    expect(promptHints(room, 'very warm').cct).toBe(2700);
    expect(promptHints(room, 'neutral warm please').cct).toBe(3500);
    expect(promptHints(room, 'neutral').cct).toBe(4000);
    expect(promptHints(room, 'crisp daylight').cct).toBe(5000);
    expect(promptHints(room, 'warm, at 4000K').cct).toBe(4000);
    expect(promptHints(room, 'warm, at 4100K').cct).toBe(3000); // not an allowed value: the word wins
    expect(promptHints(room, 'a lit menu wall').cct).toBeNull();
  });

  it('purpose: one the brief offers, the room class first', () => {
    expect(promptHints(cafeteria(), 'A cafeteria for social dining.').purpose).toBe('social dining');
    expect(promptHints(cafeteria(), 'for presentations').purpose).toBe('presentations');
    expect(promptHints(cafeteria(), 'make it nice').purpose).toBeNull();
  });

  it('writes what the prompt states over the draft; nothing stated keeps the draft', () => {
    const d = DEMO_INTENTS.Cafeteria;
    expect(withPromptHints(d, cafeteria(), '')).toBe(d);
    const h = withPromptHints(d, cafeteria(), 'very warm, for events');
    expect(h.brief).toEqual({ ...d.brief, cct: 2700, purpose: 'events' });
    expect(h.zones).toBe(d.zones);
  });
});

describe('shapeProposal', () => {
  it('demo draft: the base and the picked zones only, shaped, all open suggestions, no fixtures', () => {
    const room = cafeteria();
    const out = shapeProposal(room, seed(room), DEMO_INTENTS.Cafeteria);
    const picks = DEMO_INTENTS.Cafeteria.zones.filter((z) => z.accept);
    expect(out).toHaveLength(1 + picks.length);
    expect(out.every((i) => i.isSuggestion && i.fixtures.length === 0)).toBe(true);
    const base = out.find((i) => i.kind === 'Ambient')!;
    expect(base.target.average).toBe(DEMO_INTENTS.Cafeteria.brief.level);
    expect(base.behavior.cct).toBe(DEMO_INTENTS.Cafeteria.brief.cct);
    expect(out.map((i) => i.label)).toEqual(expect.arrayContaining(['Servery counter', 'Menu wall', 'Table pendants']));
    expect(out.some((i) => i.kind === 'Accent')).toBe(false); // left unaccepted by the draft
  });

  it('a draft without picks keeps every candidate and shapes the base; a missing base comes from the seed', () => {
    const room = office();
    const all = seed(room);
    const draft = { ...rulesDraft(room, []), brief: { ...rulesDraft(room, []).brief, level: 22 } };
    const out = shapeProposal(room, all, draft);
    expect(out.map((i) => i.id)).toEqual(all.map((i) => i.id));
    expect(out.find((i) => i.kind === 'Ambient')!.target.average).toBe(22);
    const noBase = all.filter((i) => i.kind !== 'Ambient');
    const withBase = shapeProposal(room, noBase, draft);
    expect(withBase.filter((i) => i.kind === 'Ambient')).toHaveLength(1);
    expect(withBase).toHaveLength(noBase.length + 1);
  });

  it('picks that match nothing keep every candidate', () => {
    const room = office();
    const draft = {
      brief: DEMO_INTENTS.Office.brief,
      zones: [{ kind: 'Task' as const, match: 'nowhere', label: '', level: 30, accept: true }],
    };
    expect(shapeProposal(room, seed(room), draft)).toHaveLength(seed(room).length);
  });

  it('does not change its input', () => {
    const room = cafeteria();
    const input = seed(room);
    const copy = structuredClone(input);
    shapeProposal(room, input, DEMO_INTENTS.Cafeteria);
    expect(input).toEqual(copy);
  });
});

describe('same zone', () => {
  const room = office();
  it('same wall or object, same key, or centre inside; one base per room; kinds must match', () => {
    const w1 = makeSuggestion(room, 'WallWash', washRun(room, 1), 1, null);
    const w1b = makeSuggestion(room, 'WallWash', washRun(room, 1), 1, null);
    const w0 = makeSuggestion(room, 'WallWash', washRun(room, 0), 0, null);
    expect(sameZone(w1, w1b)).toBe(true);
    expect(sameZone(w1, w0)).toBe(false);
    const a = createIntent({ kind: 'Task', region: [p2(0, 0), p2(10, 0), p2(10, 10), p2(0, 10)] });
    const inner = createIntent({ kind: 'Task', region: [p2(4, 4), p2(6, 4), p2(6, 6), p2(4, 6)] });
    const far = createIntent({ kind: 'Task', region: [p2(20, 20), p2(22, 20), p2(22, 22), p2(20, 22)] });
    expect(sameZone(inner, a)).toBe(true);
    expect(sameZone(far, a)).toBe(false);
    expect(sameZone({ ...inner, kind: 'Path' }, a)).toBe(false);
    expect(sameZone(createIntent({ kind: 'Ambient' }), createIntent({ kind: 'Ambient' }))).toBe(true);
    expect(withoutSameZones([w1b, w0, w0], [w1]).map((i) => i.id)).toEqual([w0.id]);
  });

  it('asSuggestions: open, no fixtures, a default CCT', () => {
    const [i] = asSuggestions(room, [{ ...seed(room)[0]!, isSuggestion: false, fixtures: [] }]);
    expect(i!.isSuggestion).toBe(true);
    expect(i!.behavior.cct).toBeDefined();
  });
});
