import { KeyList, type KeyGroup } from '../../src/blocks/key-list';
import type { CatalogEntry } from '../types';

const columns: KeyGroup[][] = [
  [{ title: 'Feed', rows: [{ what: 'Next, previous post', keys: ['J', 'K'] }, { what: 'Open the post', keys: ['Enter'] }, { what: 'Close, or clear a filter', keys: ['Esc'] }, { what: 'Answer an ask', keys: ['1 to 9'] }] }],
  [
    { title: 'Anywhere', rows: [{ what: 'Search the feed', keys: ['/'] }, { what: 'Jump to anything', keys: ['⌘', 'K'] }, { what: 'Settings', keys: ['⌘', ','] }] },
    { title: 'On a board', rows: [{ what: 'Answer the card', keys: ['←', '↑', '→'] }, { what: 'The fourth answer, on a board with four', keys: ['↓'] }] },
  ],
];

const entry: CatalogEntry = {
  item: 'key-list',
  summary: 'Every key the page and a board answer to, in two columns of groups, each key a cap. Settings\' Keyboard section and the ? sheet show it.',
  props: [{ name: 'columns', type: 'KeyGroup[][]', description: 'Two columns, each a list of { title, rows: [{ what, keys }] }.' }],
  usage: '<KeyList columns={KEY_COLUMNS} />',
  states: [
    { id: 'default', title: 'Feed, Anywhere and On a board', frame: 'column', render: () => <div className="mx-gutter overflow-hidden rounded-control bg-bg-grouped"><KeyList columns={columns} /></div> },
  ],
  reference: ['laptop-797-light/settings-end.png'],
};
export default entry;
