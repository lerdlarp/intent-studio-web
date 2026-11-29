// v2 bottom bar, left and right: the one prompt (describe the room, or change it in words) and the open proposal's
// Discard / Keep. A proposal is the store's open suggestions (drawn dashed on the plan); see state/store.ts
// proposeFromPrompt / keepProposal / discardProposal. The shell's BottomBar mounts both.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { studio, useStudio } from '../../state/instance';
import { issueBanner } from '../../state/display';
import { Icon } from '../shell/Icon';
import { selectHasProposal, selectRoomEmpty } from './selectors';
import { defaultPrompt, promptToPropose } from './defaultPrompt';
import './proposal.css';

export const PROMPT_PLACEHOLDER = 'Describe the room, or change it in words';

/** Whether the Propose button shows: while proposing, or with text when focused or edited since the last proposal. */
export function showProposeButton(text: string, focused: boolean, lastProposed: string | null, busy: boolean): boolean {
  if (busy) return true;
  if (text.trim() === '') return false;
  return focused || text !== lastProposed;
}

/** Whether a submit runs: never while busy; empty text only on an empty room (the room's own draft). */
export function canSubmitPrompt(text: string, busy: boolean, roomEmpty: boolean): boolean {
  return !busy && (text.trim() !== '' || roomEmpty);
}

export function PromptField() {
  const roomId = useStudio((s) => s.roomId);
  const busy = useStudio((s) => s.proposing);
  const roomEmpty = useStudio(selectRoomEmpty);
  const aiIssue = useStudio((s) => s.aiIssue);
  const room = useStudio((s) => s.design?.room);
  // a demo room's default prompt, prefilled while the room is empty: Propose on it lays out the rules' zones
  const fallback = defaultPrompt(room);
  const prefill = roomEmpty ? fallback : null;
  const [text, setText] = useState(prefill ?? '');
  const [focused, setFocused] = useState(false);
  /** The text of the last proposal in this room (kept in the field so it can be reworded and proposed again). */
  const [lastProposed, setLastProposed] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // another room: a fresh prompt (a demo room's default while it is still empty)
  // (keyed on the loaded room, not every render: a later edit or proposal keeps the designer's text)
  const loadedRoom = room?.id ?? null;
  const prefillRef = useRef(prefill);
  prefillRef.current = prefill;
  useEffect(() => {
    setText(prefillRef.current ?? '');
    setLastProposed(null);
  }, [roomId, loadedRoom]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSubmitPrompt(text, busy, roomEmpty)) return;
    const asked = text;
    setLastProposed(asked);
    void studio.getState().proposeFromPrompt(promptToPropose(asked, fallback));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') input.current?.blur();
  };

  const shown = showProposeButton(text, focused, lastProposed, busy);
  // a quiet note when the last proposal's AI call fell back to the built-in rules
  const note = lastProposed !== null && !busy && aiIssue ? issueBanner(aiIssue) : null;

  return (
    <form className={`prompt-field${focused ? ' is-focused' : ''}`} onSubmit={submit} role="search" aria-busy={busy}>
      <span className="prompt-spark" aria-hidden="true">
        <Icon name="spark" />
      </span>
      <input
        ref={input}
        type="text"
        className="prompt-input"
        data-testid="prompt-input"
        aria-label="Describe the room"
        placeholder={PROMPT_PLACEHOLDER}
        value={text}
        readOnly={busy}
        maxLength={4000}
        enterKeyHint="go"
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
      />
      {note && (
        <span className="prompt-note" role="status" title={`${note.title} ${note.detail}`}>
          Built-in rules used
        </span>
      )}
      {shown && (
        <button
          type="submit"
          className="primary prompt-propose"
          data-testid="propose-button"
          disabled={busy}
          // keep the field focused (and the button shown) while it is pressed
          onMouseDown={(e) => e.preventDefault()}
        >
          {busy ? 'Proposing…' : 'Propose'}
        </button>
      )}
    </form>
  );
}

export function ProposalActions() {
  const open = useStudio(selectHasProposal);
  const busy = useStudio((s) => s.proposing);
  if (!open) return null;
  const { keepProposal, discardProposal } = studio.getState();
  return (
    <div className="proposal-actions" role="group" aria-label="Proposal">
      <button type="button" data-testid="proposal-discard" disabled={busy} onClick={discardProposal}>
        Discard
      </button>
      <button
        type="button"
        className="primary"
        data-testid="proposal-keep"
        disabled={busy}
        onClick={() => void keepProposal()}
      >
        Keep
      </button>
    </div>
  );
}
