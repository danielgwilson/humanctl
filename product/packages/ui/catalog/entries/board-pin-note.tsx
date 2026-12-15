import { BoardPinNote } from '../../src/blocks/board-pin-note';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'board-pin-note',
  summary: 'The note field of one pin: a bar at the foot of the window with the pin\'s number, the field, the trash for a saved pin and Done, over a clear backdrop that takes the tap that closes it. Enter and Escape close it too; it stays above the on-screen keyboard.',
  props: [
    { name: 'n', type: 'number', description: 'The pin\'s number.' },
    { name: 'card', type: 'number', description: 'The card\'s number, for the field\'s name.' },
    { name: 'text', type: 'string', description: 'The note so far.' },
    { name: 'saved', type: 'boolean', description: 'A saved pin shows the trash.' },
    { name: 'onDone', type: '(text) => void', description: 'Saves and closes; empty removes the pin.' },
    { name: 'onRemove', type: '() => void', description: 'The trash.' },
  ],
  usage: '<BoardPinNote n={2} card={11} text={pin.text} saved onDone={save} onRemove={remove} />',
  states: [
    { id: 'new', title: 'A new pin, its field empty', frame: 'screen', render: () => <BoardPinNote n={4} card={23} text="" saved={false} onDone={noop} onRemove={noop} /> },
    { id: 'saved', title: 'A saved pin with its note', frame: 'screen', render: () => <BoardPinNote n={2} card={23} text="Keep this curve" saved onDone={noop} onRemove={noop} /> },
    { id: 'focus', title: 'Keyboard focus on Done', frame: 'screen', render: () => <BoardPinNote n={2} card={23} text="Keep this curve" saved onDone={noop} onRemove={noop} />, force: { selector: '[data-slot="board-pin-note"] .pin-note-done', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <BoardPinNote n={2} card={23} text="Keep this curve" saved onDone={noop} onRemove={noop} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-pin-new.png'],
};
export default entry;
