import { KeyCap } from '../../src/ios/key-cap';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'key-cap',
  summary: 'A key as the page names one: a filled cap in the palette, the key sheet and Settings, or the ringed "/" inside the laptop\'s search field.',
  props: [
    { name: 'children', type: 'string', description: 'What the key says: "K", "⌘", "esc", "1 to 9".' },
    { name: 'variant', type: '"fill" | "ring"', description: 'fill by default; ring is the search field\'s hint.' },
  ],
  usage: '<KeyCap>K</KeyCap>\n<KeyCap variant="ring">/</KeyCap>',
  states: [
    { id: 'fill', title: 'Filled caps', frame: 'inline', render: () => <span className="inline-flex gap-4"><KeyCap>⌘</KeyCap><KeyCap>K</KeyCap><KeyCap>esc</KeyCap><KeyCap>1 to 9</KeyCap></span> },
    { id: 'ring', title: 'The search field\'s hint', frame: 'inline', render: () => <KeyCap variant="ring">/</KeyCap> },
  ],
  reference: ['laptop-797-light/palette.png', 'laptop-797-light/feed-top.png'],
};
export default entry;
