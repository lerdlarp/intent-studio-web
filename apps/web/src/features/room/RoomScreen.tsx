import { useCallback, useState } from 'react';
import { studio, useStudio } from '../../state/instance';
import { BottomBar } from '../bar/BottomBar';
import { PlanCanvas } from '../plan/PlanCanvas';
import { PlanSummary } from '../plan/PlanText';
import { PlanTools } from '../plan/PlanTools';
import { Room3D } from '../room3d/Room3D';
import { Library } from '../library/Library';
import { Dialog } from '../shell/Dialog';
import { PanelBoundary } from '../shell/PanelBoundary';
import { Toast } from '../shell/Toast';

/** The project's product library as a dialog over the room screen (the table's "Upload an IES file" opens it). */
export function LibraryDialog({ onClose }: { onClose: () => void }) {
  const project = useStudio((s) => s.project);
  if (!project) return null;
  return (
    <Dialog title="Project products" onClose={onClose} wide hideTitle>
      <Library projectId={project.id} onProductsChange={(p) => studio.getState().setProjectProducts(p, project.id)} />
      <div className="row end">
        <button type="button" onClick={onClose} data-testid="library-close">
          Done
        </button>
      </div>
    </Dialog>
  );
}

/**
 * The room screen (v2): the plan (or 3D) full-bleed, one floating tool group top right (PlanTools), and one bottom bar
 * (prompt, verdict, proposal actions, Table). The stage is a two-row grid: the plan takes what the bar leaves, so the
 * bar (and the table it opens) never covers the plan. The Library dialog opens through `onLibrary`, passed down
 * BottomBar → RoomTable.
 */
export function RoomScreen() {
  const design = useStudio((s) => s.design);
  const viewMode = useStudio((s) => s.viewMode);
  const [library, setLibrary] = useState(false);
  const openLibrary = useCallback(() => setLibrary(true), []);
  if (!design) return null;

  return (
    <div className="room-stage room-stage-v2">
      <div className="stage-plan">
        <section className={`stage-views views ${viewMode}`} aria-label="Design">
          {viewMode !== '3d' && (
            <PanelBoundary name="plan">
              <PlanCanvas />
            </PanelBoundary>
          )}
          {viewMode !== '2d' && (
            <PanelBoundary name="3D">
              <Room3D />
            </PanelBoundary>
          )}
        </section>
        <PlanTools />
        {/* The plan as text, for keyboard and screen-reader users; visually hidden. */}
        <div className="sr-only-focusable">
          <PlanSummary />
        </div>
        <Toast />
      </div>
      <BottomBar onLibrary={openLibrary} />
      {library && <LibraryDialog onClose={() => setLibrary(false)} />}
    </div>
  );
}
