// The bottom bar's middle: a status dot, "N of M zones on target" and the room's muted totals (or the room size before
// any zone). Every number is an estimate.
import { useMemo } from 'react';
import { useStudio } from '../../state/instance';
import { roomVerdict, verdictText } from './verdict';

export function Verdict() {
  const design = useStudio((s) => s.design);
  const estimates = useStudio((s) => s.estimates);
  const power = useStudio((s) => s.power);
  const units = useStudio((s) => s.units);
  const text = useMemo(
    () => (design ? verdictText(roomVerdict(design, estimates, power), design.room, units) : null),
    [design, estimates, power, units],
  );
  if (!text) return null;
  return (
    <p className="bar-verdict" data-testid="verdict" data-tone={text.tone} aria-live="polite">
      <span className={`bar-dot is-${text.tone}`} aria-hidden="true" />
      <strong className="bar-headline">{text.headline}</strong>
      {text.totals && <span className="bar-totals">{text.totals}</span>}
    </p>
  );
}
