// The room screen's one bottom bar. Left: the prompt (PromptField). Middle: the verdict ("4 of 5 zones on target" and
// the room's totals, every number an estimate). Right: the proposal's Discard / Keep (ProposalActions), then the Table
// toggle. With the table open the bar grows upward to a fixed share of the stage and shows RoomTable under the same
// header row; the plan stays visible above it (the stage grid gives the bar its own row, so nothing hides under it).
import { studio, useStudio } from '../../state/instance';
import { PanelBoundary } from '../shell/PanelBoundary';
import { Icon } from '../shell/Icon';
import { PromptField, ProposalActions } from '../proposal/PromptField';
import { RoomTable } from '../table/RoomTable';
import { Verdict } from './BarVerdict';
import './bar.css';

export function BottomBar({ onLibrary }: { onLibrary: () => void }) {
  const open = useStudio((s) => s.resultsOpen);
  const { setResultsOpen } = studio.getState();
  return (
    <section className={`bottom-bar${open ? ' is-open' : ''}`} aria-label="Room" data-testid="bottom-bar">
      <div className="bar-row">
        <div className="bar-prompt">
          <PanelBoundary name="prompt">
            <PromptField />
          </PanelBoundary>
        </div>
        <Verdict />
        <div className="bar-actions">
          <ProposalActions />
          <button
            type="button"
            className="bar-table-toggle"
            aria-expanded={open}
            aria-controls="room-table-region"
            onClick={() => setResultsOpen(!open)}
            data-testid="table-toggle"
          >
            <Icon name="chevron" />
            Table
          </button>
        </div>
      </div>
      {open && (
        <div className="bar-table" id="room-table-region">
          <PanelBoundary name="table">
            <RoomTable onLibrary={onLibrary} />
          </PanelBoundary>
        </div>
      )}
    </section>
  );
}
