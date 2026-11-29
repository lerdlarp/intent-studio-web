// Server-render smoke test of the v2 room shell pieces that do not depend on other agents' files: the header (no
// steps), the plan tools and the bar's verdict. The e2e suite drives the real screen.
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
import { Header } from '../shell/Header';
import { PlanTools } from '../plan/PlanTools';
import { Verdict } from './BarVerdict';
import { Room3D } from '../room3d/Room3D';

function cafeteria(): RoomDesign {
  const room = demoRoom('Cafeteria');
  const { intents } = applyRoomIntent(room, seed(room), DEMO_INTENTS.Cafeteria);
  const d: RoomDesign = { room, intents, removedExisting: [], calculation: null, revision: 3 };
  solveAll(d, { prioritizeTaskZones: true, avoidWallWashOverlap: true, neighbourLight: true });
  return d;
}

// server rendering reads the store's initial state; render the live state instead
studio.getInitialState = studio.getState;

describe('room shell render', () => {
  const design = cafeteria();
  const estimates = Object.fromEntries(estimateAll(design, productOf));
  beforeEach(() =>
    studio.setState({
      screen: 'room',
      design,
      revision: 3,
      estimateRevision: 3,
      estimates,
      power: power(design, productOf),
      tool: 'Select',
      overlay: 'none',
      viewMode: '2d',
    }),
  );

  it('the header has the crumbs, history and Export, and no steps', () => {
    const html = renderToString(createElement(Header));
    expect(html).toContain('data-testid="export-button"');
    expect(html).toContain('aria-label="Undo"');
    expect(html).not.toContain('Room steps');
    expect(html).not.toContain('step-tab');
  });

  it('3D: a selected zone (a wall wash) gets its zone card; + Zone asks for a drag across a wall', () => {
    const wash = design.intents.find((i) => i.kind === 'WallWash' && !i.isSuggestion)!;
    studio.setState({ viewMode: '3d', selectedIntentId: wash.id });
    let html = renderToString(createElement(Room3D));
    expect(html).toContain('data-testid="zone-card"');
    expect(html).toContain(`data-intent-id="${wash.id}"`);
    expect(html).not.toContain('Drag across a wall');
    studio.setState({ tool: 'Task', selectedIntentId: null });
    html = renderToString(createElement(Room3D));
    expect(html).toContain('Drag across a wall to draw a wall zone');
    expect(html).not.toContain('data-testid="zone-card"');
    html = renderToString(createElement(PlanTools));
    expect(html).toContain('title="Stop drawing (Esc)"');
    studio.setState({ tool: 'Select' });
    expect(renderToString(createElement(PlanTools))).toContain('title="Drag across a wall to draw a wall zone"');
  });

  it('the plan tools are three toggles with their pressed state', () => {
    let html = renderToString(createElement(PlanTools));
    for (const id of ['plan-tools', 'tool-zone', 'tool-heat', 'tool-3d']) expect(html).toContain(`data-testid="${id}"`);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
    studio.setState({ tool: 'Task', overlay: 'heatmap', viewMode: '3d' });
    html = renderToString(createElement(PlanTools));
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(3);
  });

  it('the verdict counts zones on target and labels the totals an estimate', () => {
    const html = renderToString(createElement(Verdict));
    expect(html).toContain('data-testid="verdict"');
    expect(html).toMatch(/\d+ of \d+ zones? on target/);
    expect(html).toMatch(/fixtures? · [\d,]+ W · [\d.]+ W\/ft² · estimate/);
  });

  it('with no accepted zones the verdict shows the room size', () => {
    studio.setState({ design: { ...design, intents: design.intents.map((i) => ({ ...i, isSuggestion: true })) } });
    const html = renderToString(createElement(Verdict));
    expect(html).toMatch(/\d+(\.\d)? × \d+(\.\d)? ft, no lighting yet/);
  });
});
