// Server-render smoke test of the room table for a demo room (no DOM in unit tests; e2e drives the picker menu).
import { beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  DEMO_INTENTS,
  applyRoomIntent,
  demoRoom,
  estimateAll,
  power,
  productOf,
  seed,
  solveAll,
  type RoomDesign,
} from '@intent-studio/core';
import { studio } from '../../state/instance';
import { RoomTable } from './RoomTable';

function cafeteria(): RoomDesign {
  const room = demoRoom('Cafeteria');
  const { intents } = applyRoomIntent(room, seed(room), DEMO_INTENTS.Cafeteria);
  const d: RoomDesign = { room, intents, removedExisting: [], calculation: null, revision: 3 };
  solveAll(d, { prioritizeTaskZones: true, avoidWallWashOverlap: true, neighbourLight: true });
  return d;
}

// server rendering reads the store's initial state; render the live state instead
studio.getInitialState = studio.getState;

describe('room table render', () => {
  const design = cafeteria();
  const estimates = Object.fromEntries(estimateAll(design, productOf));
  const accepted = design.intents.filter((i) => !i.isSuggestion);
  const counter = design.intents.find((i) => i.label === 'Servery counter')!;
  beforeEach(() =>
    studio.setState({
      screen: 'room',
      design,
      revision: 3,
      estimateRevision: 3,
      estimates,
      power: power(design, productOf),
      selectedIntentId: counter.id,
      units: 'imperial',
    }),
  );
  const render = () => renderToString(createElement(RoomTable, { onLibrary: () => {} }));

  it('one row and one luminaire cell per accepted zone, with the fixed test ids', () => {
    const html = render();
    expect(html).toContain('data-testid="room-table"');
    expect(html.split('data-testid="table-row"').length - 1).toBe(accepted.length);
    expect(html.split('data-testid="luminaire-cell"').length - 1).toBe(accepted.length);
    for (const i of accepted) expect(html).toContain(`data-intent-id="${i.id}"`);
  });

  it('marks the selected zone and labels every value an estimate', () => {
    const html = render();
    expect(html.split('aria-selected="true"').length - 1).toBe(1);
    expect(html).toMatch(/<tr[^>]*data-intent-id="[^"]+"[^>]*aria-selected="true"/);
    expect(html).toContain('Every value is an estimate.');
    expect(html).toMatch(/fc · estimate/);
    expect(html).toMatch(/W\/ft²/);
  });

  it('generic stand-ins carry the Generic chip', () => {
    const html = render();
    expect(html).toContain('>Generic<');
  });

  it('metric units show lux and W/m²', () => {
    studio.setState({ units: 'metric' });
    const html = render();
    expect(html).toMatch(/lx · estimate/);
    expect(html).toMatch(/W\/m²/);
  });
});
