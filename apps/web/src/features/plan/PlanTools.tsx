// The one floating tool group over the plan (top right): + Zone draws a zone (on the plan, or across a wall in 3D), Heat shows the estimate heat overlay,
// 3D switches the view. Each is a toggle with aria-pressed; nothing else floats over the plan.
import type { StudioTool } from '@intent-studio/core';
import { studio, useStudio } from '../../state/instance';
import '../bar/bar.css';

/** The tool + Zone arms: an area kind, so a drag draws a rectangle (or clicks a polygon). The new-zone card names it. */
export const DRAW_ZONE_TOOL: StudioTool = 'Task';

export function PlanTools() {
  const tool = useStudio((s) => s.tool);
  const overlay = useStudio((s) => s.overlay);
  const viewMode = useStudio((s) => s.viewMode);
  const { setTool, setOverlay, setViewMode } = studio.getState();
  const drawing = tool !== 'Select';
  const heat = overlay === 'heatmap';
  const threeD = viewMode === '3d';
  return (
    <div className="plan-tools" role="toolbar" aria-label="Plan tools" data-testid="plan-tools">
      <button
        type="button"
        aria-pressed={drawing}
        // on the plan a drag draws a floor zone; in 3D a drag across a wall draws a wall zone
        onClick={() => setTool(drawing ? 'Select' : DRAW_ZONE_TOOL)}
        title={
          drawing
            ? 'Stop drawing (Esc)'
            : threeD
              ? 'Drag across a wall to draw a wall zone'
              : 'Drag on the plan to draw a zone'
        }
        data-testid="tool-zone"
      >
        + Zone
      </button>
      <button
        type="button"
        aria-pressed={heat}
        onClick={() => setOverlay(heat ? 'none' : 'heatmap')}
        title="Estimated light levels over the room"
        data-testid="tool-heat"
      >
        Heat
      </button>
      <button
        type="button"
        aria-pressed={threeD}
        onClick={() => {
          if (!threeD && drawing) setTool('Select');
          setViewMode(threeD ? '2d' : '3d');
        }}
        title={threeD ? 'Back to the plan' : 'View the room in 3D'}
        data-testid="tool-3d"
      >
        3D
      </button>
    </div>
  );
}
