// Prompt field / proposal actions: the button and submit rules, and a server-render smoke test (no DOM in unit tests;
// the e2e suite drives the real bar through the test ids).
import { beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { demoRoom, seed, type RoomDesign } from '@intent-studio/core';
import { studio } from '../../state/instance';
import { PROMPT_PLACEHOLDER, PromptField, ProposalActions, canSubmitPrompt, showProposeButton } from './PromptField';

// server rendering reads the store's initial state; render the live state instead
studio.getInitialState = studio.getState;

const design = (suggested: boolean): RoomDesign => {
  const room = demoRoom('Cafeteria');
  return {
    room,
    intents: seed(room).map((i) => ({ ...i, isSuggestion: suggested })),
    removedExisting: [],
    calculation: null,
    revision: 1,
  };
};

describe('Propose button', () => {
  it('shows with text when focused or edited since the last proposal, and always while proposing', () => {
    expect(showProposeButton('', true, null, false)).toBe(false);
    expect(showProposeButton('   ', true, null, false)).toBe(false);
    expect(showProposeButton('a cafeteria', true, null, false)).toBe(true);
    expect(showProposeButton('a cafeteria', false, null, false)).toBe(true); // typed, then blurred
    expect(showProposeButton('a cafeteria', false, 'a cafeteria', false)).toBe(false); // proposed, unchanged
    expect(showProposeButton('a cafeteria', true, 'a cafeteria', false)).toBe(true); // focused again to reword
    expect(showProposeButton('a warm cafeteria', false, 'a cafeteria', false)).toBe(true);
    expect(showProposeButton('', false, null, true)).toBe(true);
  });

  it('submits text, or an empty prompt on an empty room; never while proposing', () => {
    expect(canSubmitPrompt('a cafeteria', false, false)).toBe(true);
    expect(canSubmitPrompt('', false, true)).toBe(true);
    expect(canSubmitPrompt(' ', false, false)).toBe(false);
    expect(canSubmitPrompt('a cafeteria', true, true)).toBe(false);
  });
});

describe('prompt bar render', () => {
  beforeEach(() => studio.setState({ screen: 'room', roomId: 'r', design: design(false), proposing: false }));

  it('prompt field: input with the placeholder; no Propose button while empty', () => {
    const html = renderToString(createElement(PromptField));
    expect(html).toContain('data-testid="prompt-input"');
    expect(html).toContain(PROMPT_PLACEHOLDER);
    expect(html).not.toContain('data-testid="propose-button"');
  });

  it('an empty demo room: the default prompt is prefilled and Propose shows', () => {
    studio.setState({ design: { ...design(false), intents: [] } });
    const html = renderToString(createElement(PromptField));
    expect(html).toContain('value="Cafeteria for social dining, from the built-in rules"');
    expect(html).toContain('data-testid="propose-button"');
  });

  it('while proposing: the button reads Proposing… and is disabled', () => {
    studio.setState({ proposing: true });
    const html = renderToString(createElement(PromptField));
    expect(html).toMatch(/data-testid="propose-button"[^>]*disabled/);
    expect(html).toContain('Proposing…');
  });

  it('Keep / Discard only while a proposal is open', () => {
    expect(renderToString(createElement(ProposalActions))).toBe('');
    studio.setState({ design: design(true) });
    const html = renderToString(createElement(ProposalActions));
    expect(html).toContain('data-testid="proposal-discard"');
    expect(html).toContain('data-testid="proposal-keep"');
    expect(html.indexOf('proposal-discard')).toBeLessThan(html.indexOf('proposal-keep'));
  });
});
