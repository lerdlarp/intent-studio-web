// The room heat legend, one compact line under the plan tools: a colour strip from the scale's low end to the room's
// 95th percentile, labelled an estimate. One scale for every zone, each measured at its own height.
import { heatRamp, type HeatScale } from '@intent-studio/core';
import { illuminanceUnit, illuminanceValue } from '../../state/display';
import type { Units } from '../../state/store';

export function RoomHeatLegend({ scale, full, units }: { scale: HeatScale; full: boolean; units: Units }) {
  const stops = heatRamp()
    .map((s) => `rgb(${s.color.join(',')}) ${(s.position * 100).toFixed(1)}%`)
    .join(', ');
  return (
    <div
      className="heat-legend plan-heat-line small"
      role="note"
      aria-label={`Heat legend: ${illuminanceValue(scale.min, units)} to ${illuminanceValue(scale.max, units)} ${illuminanceUnit(units)} estimate`}
      data-testid="heat-legend"
      data-source={full ? 'calculation' : 'quick'}
      title={`Whole room, one scale; each zone measured at its own height. ${full ? 'Full calculation' : 'Quick estimate'}.`}
    >
      <span aria-hidden="true">{illuminanceValue(scale.min, units)}</span>
      <span className="ramp" style={{ background: `linear-gradient(90deg, ${stops})` }} aria-hidden="true" />
      <span aria-hidden="true">
        {illuminanceValue(scale.max, units)} {illuminanceUnit(units)} <span className="muted">estimate</span>
      </span>
      <span className="sr-only">{full ? 'Full calculation' : 'Quick estimate'}</span>
    </div>
  );
}
