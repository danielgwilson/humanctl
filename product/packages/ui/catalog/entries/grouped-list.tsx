import { GroupedList } from '../../src/ios/grouped-list';
import { ListRow } from '../../src/ios/list-row';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'grouped-list',
  summary: 'The grouped box inside a post that holds rows, a picture or a figure.',
  props: [
    { name: 'children', type: 'ReactNode', description: 'Rows, a picture or a figure.' },
    { name: 'label', type: 'string', description: 'A name for the group.' },
    { name: 'as', type: '"div" | "figure"', description: 'figure for a picture with its rows.' },
    { name: 'unclipped', type: 'boolean', description: 'A box with one control and nothing to clip (a page row): the control\'s hit area may reach past the box.' },
  ],
  usage: '<GroupedList><ListRow label="link check" value="0 broken of 1,204" /></GroupedList>',
  states: [
    { id: 'rows', title: 'Two rows', frame: 'column', render: () => <div className="px-gutter pb-12"><GroupedList><ListRow label="link check" value="0 broken of 1,204" /><ListRow label="unit tests" value="212 pass, 0 fail" /></GroupedList></div> },
  ],
  reference: ['phone-956-light/feed-top.png'],
};
export default entry;
