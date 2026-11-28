// Derived proposal state (no stored flag): a proposal is open while the design holds any open suggestion.
import type { StudioData } from '../../state/store';

type DesignOf = Pick<StudioData, 'design'>;

/** A proposal is open: the design holds at least one open suggestion (drawn dashed; Keep / Discard apply). */
export const selectHasProposal = (s: DesignOf): boolean => s.design?.intents.some((i) => i.isSuggestion) ?? false;

/** How many open suggestions the proposal holds (0 when none). A number, so it is safe as a store hook selector. */
export const selectProposalCount = (s: DesignOf): number =>
  s.design?.intents.reduce((n, i) => n + (i.isSuggestion ? 1 : 0), 0) ?? 0;

/** The room has no zones at all, accepted or proposed (the plan's empty state; the bar shows the room size). */
export const selectRoomEmpty = (s: DesignOf): boolean => (s.design?.intents.length ?? 0) === 0;
