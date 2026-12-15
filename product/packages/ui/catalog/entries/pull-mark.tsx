import type { CSSProperties, ReactElement } from 'react';
import { PullMark } from '../../src/ios/pull-mark';
import type { CatalogEntry } from '../types';

/** The mark as the pull leaves it: p is the pull's share of 64 px, y the pull in px; a phase adds its class. */
const at = (p: number, y: number, phase?: 'is-spin'): ReactElement => (
  <div className="relative h-full min-h-dvh" style={{ '--pull-p': p, '--pull-y': y } as CSSProperties}>
    <PullMark ref={(el) => { if (el && phase) el.classList.add(phase); }} />
  </div>
);

const entry: CatalogEntry = {
  item: 'pull-mark',
  summary: "Pulling the feed draws the ring from the app icon. The tick closes the ring at 64 px. Releasing fills the knob and pulses the dial until the feed finishes reloading.",
  props: [{ name: 'ref', type: 'Ref<HTMLDivElement>', description: 'The frame sets --pull-p and --pull-y on it, and is-spin and is-out.' }],
  usage: '<FeedShell onRefresh={reload} ... /> draws it; it is not placed by hand.',
  states: [
    { id: 'half', title: 'Half way', frame: 'screen', render: () => at(0.5, 32) },
    { id: 'ready', title: 'Past the line: let go to reload', frame: 'screen', render: () => at(1, 64) },
    { id: 'spin', title: 'Reloading', frame: 'screen', render: () => at(1, 0, 'is-spin'), reducedMotion: true },
  ],
  reference: [],
};
export default entry;
