import { describe, expect, it } from 'vitest';
import { cafeteria, demoRoom, office, seed } from '@intent-studio/core';
import { defaultPrompt, promptToPropose } from './defaultPrompt';

describe('demo default prompt', () => {
  it('reads the demo brief for each demo room', () => {
    expect(defaultPrompt(demoRoom('Cafeteria'))).toBe('Cafeteria for social dining, from the built-in rules');
    expect(defaultPrompt(demoRoom('Office'))).toBe('Open office for focused desk work, from the built-in rules');
  });

  it('is null for a room that is not a demo, and for no room', () => {
    const room = { ...office(), id: 'not-a-demo' };
    expect(defaultPrompt(room)).toBeNull();
    expect(defaultPrompt(null)).toBeNull();
  });

  it('the unedited default proposes the room draft (empty prompt); edited text is proposed as typed', () => {
    const d = defaultPrompt(demoRoom('Cafeteria'));
    expect(promptToPropose(d!, d)).toBe('');
    expect(promptToPropose(`  ${d!} `, d)).toBe('');
    expect(promptToPropose(`${d!}, warmer`, d)).toBe(`${d!}, warmer`);
    expect(promptToPropose('A quiet library', null)).toBe('A quiet library');
  });

  it('demo rooms seed rules zones to propose', () => {
    expect(seed(cafeteria()).length).toBeGreaterThan(0);
  });
});
