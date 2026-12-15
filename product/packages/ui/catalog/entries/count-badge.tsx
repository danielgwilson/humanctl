import { CountBadge } from '../../src/ios/count-badge';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'count-badge',
  summary: 'The red count on a tab: cards waiting on the Taste tab.',
  props: [
    { name: 'count', type: 'number', description: 'Nothing draws at 0.' },
    { name: 'label', type: 'string', description: 'What the count is: "2 waiting".' },
  ],
  usage: '<CountBadge count={2} label="2 waiting" />',
  states: [
    { id: 'one-digit', title: 'One digit', frame: 'inline', render: () => <CountBadge count={2} label="2 waiting" /> },
    { id: 'three-digits', title: 'Three digits', frame: 'inline', render: () => <CountBadge count={190} label="190 waiting" /> },
  ],
  reference: ['phone-956-light/feed-top.png'],
};
export default entry;
