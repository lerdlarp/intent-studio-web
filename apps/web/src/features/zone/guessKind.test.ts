import { describe, expect, it } from 'vitest';
import { guessKind, matchKind } from './guessKind';

// A new zone's kind is guessed from its name; with no hint it keeps the drawing tool's kind.
describe('guessKind', () => {
  it.each([
    ['Exit path', 'Path'],
    ['Main corridor', 'Path'],
    ['Servery counter', 'Task'],
    ['Reception desks', 'Task'],
    ['Menu wall', 'WallWash'],
    ['Table pendants', 'FeaturePendant'],
    ['Raised ceiling', 'CeilingGlow'],
    ['Perimeter cove', 'CeilingGlow'],
    ['Art niche', 'Accent'],
    ['Feature plant', 'Accent'],
    ['Keep dim by the screen', 'KeepDim'],
    ['Dining area', 'Ambient'],
  ] as const)('%s → %s', (name, kind) => {
    expect(guessKind(name)).toBe(kind);
  });

  it('prefers the more specific hint when a name has two', () => {
    expect(guessKind('Feature wall')).toBe('WallWash');
    expect(guessKind('Pendants over the counter')).toBe('FeaturePendant');
  });

  it('matches whole words and plurals, not fragments', () => {
    expect(matchKind('Walls')).toBe('WallWash');
    expect(matchKind('Benches')).toBe('Task');
    expect(matchKind('Artisan bakery')).toBeNull();
    expect(matchKind('Dimension check')).toBeNull();
  });

  it('falls back to the given kind (default Ambient) with no hint or no name', () => {
    expect(guessKind('Zone 4')).toBe('Ambient');
    expect(guessKind('', 'Task')).toBe('Task');
    expect(guessKind('   ', 'Path')).toBe('Path');
    expect(matchKind('')).toBeNull();
  });
});
