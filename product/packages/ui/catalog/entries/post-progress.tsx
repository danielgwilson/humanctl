import { PostProgress } from '../../src/blocks/post-progress';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'post-progress',
  summary: 'A progress block: the percent in large figures, how many of how many beside it, and the bar under them.',
  props: [{ name: 'block', type: 'ProgressBlock', description: 'done, total and an optional label.' }],
  usage: '<PostProgress block={block} />',
  states: [
    { id: 'steps', title: 'Four of nine', frame: 'column', render: () => <div className="px-gutter pb-12"><PostProgress block={{ type: 'progress', done: 4, total: 9, label: 'formats' }} /></div> },
    { id: 'meter', title: 'Many steps', frame: 'column', render: () => <div className="px-gutter pb-12"><PostProgress block={{ type: 'progress', done: 311, total: 500, label: 'photos' }} /></div> },
    { id: 'done', title: 'Done', frame: 'column', render: () => <div className="px-gutter pb-12"><PostProgress block={{ type: 'progress', done: 9, total: 9 }} /></div> },
  ],
  reference: ['phone-956-light/feed-progress.png', 'phone-956-light/feed-meter.png'],
};
export default entry;
