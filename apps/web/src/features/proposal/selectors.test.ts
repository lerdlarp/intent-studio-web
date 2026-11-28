import { describe, expect, it } from 'vitest';
import { createIntent, office, type LightingIntent, type RoomDesign } from '@intent-studio/core';
import { selectHasProposal, selectProposalCount, selectRoomEmpty } from './selectors';

const withIntents = (intents: LightingIntent[]): { design: RoomDesign } => ({
  design: { room: office(), intents, removedExisting: [], revision: 0, calculation: null } as unknown as RoomDesign,
});

describe('proposal selectors', () => {
  it('no design: no proposal, empty', () => {
    expect(selectHasProposal({ design: null })).toBe(false);
    expect(selectProposalCount({ design: null })).toBe(0);
    expect(selectRoomEmpty({ design: null })).toBe(true);
  });

  it('an empty room has no proposal', () => {
    const s = withIntents([]);
    expect(selectHasProposal(s)).toBe(false);
    expect(selectProposalCount(s)).toBe(0);
    expect(selectRoomEmpty(s)).toBe(true);
  });

  it('accepted zones only: no proposal, not empty', () => {
    const s = withIntents([createIntent({ isSuggestion: false }), createIntent({ isSuggestion: false })]);
    expect(selectHasProposal(s)).toBe(false);
    expect(selectProposalCount(s)).toBe(0);
    expect(selectRoomEmpty(s)).toBe(false);
  });

  it('any open suggestion is an open proposal; the count is the suggestions only', () => {
    const s = withIntents([
      createIntent({ isSuggestion: false }),
      createIntent({ isSuggestion: true }),
      createIntent({ isSuggestion: true }),
    ]);
    expect(selectHasProposal(s)).toBe(true);
    expect(selectProposalCount(s)).toBe(2);
    expect(selectRoomEmpty(s)).toBe(false);
  });
});
