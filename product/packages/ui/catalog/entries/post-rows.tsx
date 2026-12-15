import { PostRows } from '../../src/blocks/post-rows';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'post-rows',
  summary: 'Check and link blocks: a key and its value in a grouped box; consecutive ones share the box.',
  props: [{ name: 'blocks', type: 'Array<CheckBlock | LinkBlock>', description: 'The rows, in order.' }],
  usage: '<PostRows blocks={[check, link]} />',
  states: [
    { id: 'check', title: 'A check', frame: 'column', render: () => <div className="px-gutter pb-12"><PostRows blocks={[{ type: 'check', what: 'unit tests', result: '212 pass, 0 fail' }]} /></div> },
    { id: 'check-and-link', title: 'A check and a link', frame: 'column', render: () => <div className="px-gutter pb-12"><PostRows blocks={[{ type: 'check', what: 'link check', result: '0 broken of 1,204' }, { type: 'link', url: 'https://fieldnotes.example/guide', label: 'Published copy' }]} /></div> },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/feed-done-link.png'],
};
export default entry;
