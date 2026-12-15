// The line that replaces the buttons once an ask is settled: a drawn check and "You chose $25 deposit", or a
// plain line when the agent closed it or a later post settled it (lib/hub-page.ts:141-142 .settled,
// settledHtml :476-488; the check is drawn in on arrival, lib/hub-settle-page.ts:28-32).
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import type { Settled } from '../lib/post-types';

export interface SettledAnswerProps {
  settled: Settled;
}

export function SettledAnswer({ settled }: SettledAnswerProps): ReactElement {
  return (
    <p data-slot="settled-answer" className="mt-10 flex items-center gap-6 type-subheadline text-label-secondary">
      {settled.checked ? <Glyph name="settled" className="settled-check size-glyph-small flex-none text-tint-text" /> : null}
      <span>{settled.note ? `${settled.text}: ${settled.note}` : settled.text}</span>
    </p>
  );
}
