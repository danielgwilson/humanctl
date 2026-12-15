// Pulling the feed draws the humanctl dial. --pull-p runs from 0 to 1 over 64 px, and --pull-y tracks
// distance in pixels. On release the knob fills and the ring pulses (is-spin) until it shrinks away
// after reload (is-out). Settings can switch the icon to the accent color with data-pull-mark.
// blocks/feed-pull.ts handles input.
import type { ReactElement, Ref } from 'react';

export interface PullMarkProps {
  ref?: Ref<HTMLDivElement>;
}

export function PullMark({ ref }: PullMarkProps): ReactElement {
  return (
    <div ref={ref} data-slot="pull-mark" className="pull-mark" aria-hidden="true">
      <svg viewBox="0 0 28 28" fill="none" strokeLinecap="round">
        <circle className="pull-mark-knob" cx="14" cy="14" r="13" />
        <path className="pull-mark-ring" pathLength={1} d="M21.60 17.07A8.2 8.2 0 1 1 21.60 10.93" />
        <path className="pull-mark-tick" pathLength={1} d="M19.6 14H24.2" />
      </svg>
    </div>
  );
}
