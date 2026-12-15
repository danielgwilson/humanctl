import { UnreadDot } from '../../src/ios/unread-dot';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'unread-dot',
  summary: 'An accent dot marks a post that is unread or needs your attention.',
  props: [
    { name: 'label', type: 'string', description: 'Tooltip and accessible name; "Needs you" by default.' },
    { name: 'ring', type: 'number', description: 'Ringing three times, 4.5 s in all, started this many ms ago (lib/hub-dot-page.ts:31-33).' },
  ],
  usage: '<UnreadDot />',
  states: [
    { id: 'default', title: 'Needs you', frame: 'inline', render: () => <UnreadDot /> },
    { id: 'ring', title: 'Ringing (shots show its end)', frame: 'inline', render: () => <UnreadDot ring={0} /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => <UnreadDot ring={0} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-needs-you.png'],
};
export default entry;
