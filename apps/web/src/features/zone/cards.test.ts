// Server-render smoke test of the v2 zone cards on the cafeteria demo (no DOM in unit tests; e2e drives the real plan).
import { beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  DEMO_INTENTS,
  applyRoomIntent,
  demoRoom,
  estimateAll,
  productOf,
  seed,
  solveAll,
  type RoomDesign,
} from '@intent-studio/core';
import { studio } from '../../state/instance';
import { ZoneCard } from './ZoneCard';
import { NewZoneCard, defaultLevel } from './NewZoneCard';

function cafeteria(): RoomDesign {
  const room = demoRoom('Cafeteria');
  const { intents } = applyRoomIntent(room, seed(room), DEMO_INTENTS.Cafeteria);
  const d: RoomDesign = { room, intents, removedExisting: [], calculation: null, revision: 3 };
  solveAll(d, { prioritizeTaskZones: true, avoidWallWashOverlap: true, neighbourLight: true });
  return d;
}

studio.getInitialState = studio.getState;

const strip = (html: string) => html.replace(/<!-- -->/g, '');

describe('zone cards render', () => {
  const design = cafeteria();
  const estimates = Object.fromEntries(estimateAll(design, productOf));
  const zone = design.intents.find((i) => !i.isSuggestion && i.kind !== 'KeepDim' && i.fixtures.length > 0)!;
  const label = { id: zone.id, x: 300, y: 100, w: 120, h: 18, priority: 1, dy: 0 };
  beforeEach(() =>
    studio.setState({ screen: 'room', design, revision: 3, estimateRevision: 3, estimates, selectedIntentId: zone.id }),
  );

  it('zone card: name, target stepper, labelled estimate, one-line luminaire with a type switch, nothing else', () => {
    const html = strip(renderToString(createElement(ZoneCard, { label, width: 1000, height: 600 })));
    for (const id of ['zone-card', 'zone-target-input', 'zone-target-minus', 'zone-target-plus', 'zone-estimate'])
      expect(html).toContain(`data-testid="${id}"`);
    expect(html).toContain(zone.label);
    expect(html).toContain('Estimate');
    expect(html).toMatch(/\d+ ×</);
    // the switch lists types only, never one entry per lumen package
    expect(html).toContain('data-testid="zone-luminaire-type"');
    const options = [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)];
    expect(options.length).toBeGreaterThan(1);
    for (const [, value, text] of options) {
      expect(value).toMatch(/^type:/);
      expect(text).not.toMatch(/\d lm/);
    }
    expect(html).toMatch(/<option value="type:[^"]+" selected="">[^<]+\(suggested\)/);
    expect(html).not.toMatch(/type="range"|More settings|Snap|Delete/);
  });

  it('zone card: a miss names the shortfall beside the first fix', () => {
    const missing = { ...zone, target: { minimum: null, average: estimates[zone.id]!.average * 2, maximum: null } };
    studio.setState({ design: { ...design, intents: design.intents.map((i) => (i.id === zone.id ? missing : i)) } });
    const html = strip(renderToString(createElement(ZoneCard, { label, width: 1000, height: 600 })));
    expect(html).toMatch(/Short by [\d.]+ fc/);
    expect(html).toContain('data-testid="zone-fix"');
    expect(html).toMatch(/Add \d+ fixtures?/);
  });

  it('a proposed zone shows its facts read-only with Add zone and Dismiss', () => {
    const proposed = { ...zone, isSuggestion: true };
    studio.setState({ design: { ...design, intents: design.intents.map((i) => (i.id === zone.id ? proposed : i)) } });
    const html = strip(renderToString(createElement(ZoneCard, { label, width: 1000, height: 600 })));
    expect(html).not.toContain('data-testid="zone-target-input"');
    expect(html).toContain('data-testid="zone-add"');
    expect(html).toContain('data-testid="zone-dismiss"');
  });

  it('a proposed zone is not estimated until added: "Once added", never "Estimating…"', () => {
    const proposed = { ...zone, isSuggestion: true };
    const { [zone.id]: _gone, ...rest } = studio.getState().estimates;
    studio.setState({
      design: { ...design, intents: design.intents.map((i) => (i.id === zone.id ? proposed : i)) },
      estimates: rest,
    });
    const html = strip(renderToString(createElement(ZoneCard, { label, width: 1000, height: 600 })));
    expect(html).toContain('Once added');
    expect(html).not.toContain('Estimating');
  });

  it('new zone card: name, kind with every kind, target prefilled from the kind default, Add zone', () => {
    const html = strip(
      renderToString(
        createElement(NewZoneCard, {
          room: design.room,
          rect: { x0: 100, y0: 100, x1: 200, y1: 200 },
          width: 1000,
          height: 600,
          units: 'imperial',
          fallbackKind: 'Task',
          onAdd: () => {},
          onCancel: () => {},
        }),
      ),
    );
    for (const id of ['new-zone-card', 'new-zone-name', 'new-zone-kind', 'new-zone-target', 'new-zone-add'])
      expect(html).toContain(`data-testid="${id}"`);
    expect(html.match(/<option /g)).toHaveLength(8);
    expect(html).toContain(`value="${defaultLevel(design.room, 'Task')}"`);
  });
});
