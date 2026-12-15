import { EmptyState } from '../../src/ios/empty-state';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'empty-state',
  summary: 'What a list shows when it has nothing: a grouped box with a bold line and a quiet one.',
  props: [
    { name: 'title', type: 'string', description: 'The bold line.' },
    { name: 'detail', type: 'string', description: 'The quiet line.' },
  ],
  usage: '<EmptyState title="Nothing here yet" detail="Posts and asks from every machine land here, newest first." />',
  states: [
    { id: 'feed', title: 'An empty feed', frame: 'column', render: () => <div className="pb-12"><EmptyState title="Nothing here yet" detail="Posts and asks from every machine land here, newest first." /></div> },
  ],
  reference: ['phone-956-light/feed-empty.png'],
};
export default entry;
