import { HiddenLocked } from '../../src/blocks/hidden-locked';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'hidden-locked',
  summary: 'A link to a hidden post or board while hidden things are off: a lock, one line and Show, centered in the space under the bar.',
  props: [
    { name: 'title', type: 'string', description: '"This post is hidden" or "This board is hidden".' },
    { name: 'onShow', type: '() => void', description: 'Shows hidden things (through the lock when it is on).' },
  ],
  usage: '<HiddenLocked title="This post is hidden" onShow={() => hidden.show("link")} />',
  states: [
    { id: 'post', title: 'A hidden post', frame: 'column', render: () => <HiddenLocked title="This post is hidden" onShow={noop} /> },
    { id: 'board', title: 'A hidden board', frame: 'column', render: () => <HiddenLocked title="This board is hidden" onShow={noop} /> },
    { id: 'focus', title: 'Keyboard focus on Show', frame: 'column', render: () => <HiddenLocked title="This post is hidden" onShow={noop} />, force: { selector: '[data-slot="hidden-locked"] button', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/item-locked.png', 'phone-956-light/board-hidden.png'],
};
export default entry;
