import { BoardPlacingBar } from '../../src/blocks/board-placing-bar';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'board-placing-bar',
  summary: 'The bar at the foot of the window while Pin a comment is on: it says to tap the picture, and Cancel ends placing. It leaves the picture free to tap; one pin or Escape ends it too.',
  props: [{ name: 'onCancel', type: '() => void', description: 'Cancel: ends placing.' }],
  usage: '<BoardPlacingBar onCancel={() => setPlacing(false)} />',
  states: [
    { id: 'default', title: 'Placing a pin', frame: 'screen', render: () => <BoardPlacingBar onCancel={noop} /> },
    { id: 'focus', title: 'Keyboard focus on Cancel', frame: 'screen', render: () => <BoardPlacingBar onCancel={noop} />, force: { selector: '[data-slot="board-placing-bar"] .placing-bar-cancel', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
