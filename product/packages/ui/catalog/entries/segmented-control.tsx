import { SegmentedControl } from '../../src/primitives/segmented-control';
import type { CatalogEntry } from '../types';
import { Controlled } from './kit';

const segments = [
  { id: 'all', label: 'All' },
  { id: 'needs', label: 'Needs you', count: 6 },
  { id: 'saved', label: 'Saved' },
  { id: 'pinned', label: 'Pinned' },
];

const at = (start: string, size: 'tall' | 'regular' | 'chips' = 'tall') => () => (
  <div className="px-gutter pt-4 pb-8">
    <Controlled initial={start}>{(v, set) => <SegmentedControl label="Show" size={size} segments={segments} value={v} onChange={set} />}</Controlled>
  </div>
);

const entry: CatalogEntry = {
  item: 'segmented-control',
  summary: 'One choice of a few, with a thumb that slides to it: the feed\'s scopes, shown when the needs-you count is tapped. Base UI ToggleGroup.',
  props: [
    { name: 'segments', type: 'Segment[]', description: 'id, label and an optional count in the accent.' },
    { name: 'value', type: 'string', description: 'The selected segment\'s id.' },
    { name: 'onChange', type: '(id: string) => void', description: 'A new segment was picked.' },
    { name: 'label', type: 'string', description: 'The group\'s accessible name.' },
    { name: 'size', type: "'tall' | 'regular' | 'chips'", description: 'The default tall style is 38 px for feed scopes. The regular style is 36 px for Settings. The chips style uses separate rounded controls with a filled selection for Feed and Boards.' },
  ],
  usage: '<SegmentedControl label="Show" segments={scopes} value={scope} onChange={setScope} />',
  states: [
    { id: 'needs-you', title: 'Needs you selected', frame: 'column', render: at('needs') },
    { id: 'all', title: 'All selected', frame: 'column', render: at('all') },
    { id: 'regular', title: 'Regular size (Settings)', frame: 'column', render: at('needs', 'regular') },
    { id: 'chips', title: 'Chips: the active one filled, the others bare (Feed and Boards)', frame: 'column', render: at('all', 'chips') },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: at('needs'), force: { selector: '[data-slot="segmented-control"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: at('needs'), reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-needs-you.png', 'laptop-797-light/feed-needs-you.png'],
};
export default entry;
