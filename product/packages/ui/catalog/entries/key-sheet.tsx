import { KeySheet, type KeyGroup } from '../../src/blocks/key-sheet';
import type { CatalogEntry } from '../types';

const columns: KeyGroup[][] = [
  [{
    title: 'Feed',
    rows: [
      { what: 'Next, previous post', keys: ['J', 'K'] }, { what: 'Open the post', keys: ['Enter'] }, { what: 'Close, or clear a filter', keys: ['Esc'] },
      { what: 'Answer an ask', keys: ['1 to 9'] }, { what: 'Mark read or unread', keys: ['S', 'U'] }, { what: 'React', keys: ['R'] },
      { what: 'Save', keys: ['B'] }, { what: 'Pin', keys: ['P'] }, { what: 'Snooze, unsnooze', keys: ['Z'] }, { what: 'Copy as markdown', keys: ['C'] },
    ],
  }],
  [
    { title: 'Anywhere', rows: [{ what: 'Search the feed', keys: ['/'] }, { what: 'Jump to anything', keys: ['⌘', 'K'] }, { what: 'Settings', keys: ['⌘', ','] }, { what: 'This list', keys: ['?'] }] },
    {
      title: 'On a board',
      rows: [
        { what: 'Answer the card', keys: ['←', '↑', '→'] }, { what: 'The fourth answer, on a board with four', keys: ['↓'] }, { what: 'Skip', keys: ['S'] },
        { what: 'Back one card', keys: ['Z'] }, { what: 'Card details', keys: ['Space'] }, { what: 'Write a note', keys: ['N'] },
      ],
    },
  ],
];

const entry: CatalogEntry = {
  item: 'key-sheet',
  summary: '? shows every key in a small glass panel at the bottom left: the feed\'s keys, the keys that work anywhere, and the board\'s. Not a centered sheet.',
  props: [
    { name: 'open', type: 'boolean', description: 'Shown.' },
    { name: 'byKey', type: 'boolean', description: 'A key opened it: no animation.' },
    { name: 'columns', type: 'KeyGroup[][]', description: 'Two columns of groups, each a title and rows of what and keys.' },
    { name: 'contained', type: 'boolean', description: 'Sit in the parent, not the window (the catalog).' },
  ],
  usage: '<KeySheet open={open} byKey={byKey} columns={keyColumns()} />',
  states: [
    { id: 'open', title: 'Open', frame: 'screen', devices: ['laptop'], render: () => <KeySheet open byKey columns={columns} contained /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', devices: ['laptop'], render: () => <KeySheet open byKey={false} columns={columns} contained />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
