import { BoardPinNote } from '../../src/blocks/board-pin-note';
import { BoardZoomPins } from '../../src/blocks/board-zoom-pins';
import { MediaViewer } from '../../src/blocks/media-viewer';
import { cloudPins, cloudThree } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// Cloud 3 full screen, as the board opens it (no Share), with its two pins.
const items = [{ kind: 'image' as const, url: cloudThree.picture!.url, title: '#23 · Cloud 3' }];

const entry: CatalogEntry = {
  item: 'board-zoom-pins',
  summary: 'Pins on a card\'s picture in the full-screen viewer: the markers over the drawn picture, with Pin a comment on, one tap drops a pin; hold a pin to move it, tap a pin for its note, which opens over the viewer.',
  props: [
    { name: 'image', type: 'RefObject<HTMLImageElement>', description: 'The viewer\'s picture (MediaViewer passes it to `layer`).' },
    { name: 'marks', type: 'BoardPinMark[]', description: 'The card\'s pins: n, x, y, text.' },
    { name: 'active', type: 'number', description: 'The pin whose note is open.' },
    { name: 'placing', type: 'boolean', description: 'Pin a comment is on: one tap on the picture drops a pin.' },
    { name: 'onOpen', type: '(n) => void', description: 'A pin was tapped, or held and let go in place.' },
    { name: 'onDrop', type: '(d) => void', description: 'A tap while placing dropped a new pin (n null), or a held pin was carried.' },
    { name: 'note', type: 'ReactNode', description: 'The open pin\'s note bar (BoardPinNote), drawn over the viewer.' },
  ],
  usage: '<MediaViewer open items={items} index={0} onClose={close} layer={(img) => <BoardZoomPins image={img} marks={marks} onOpen={open} onDrop={drop} />} />',
  states: [
    { id: 'pins', title: 'A card\'s picture with its pins', frame: 'screen', render: () => <MediaViewer contained open items={items} index={0} onClose={noop} layer={(img) => <BoardZoomPins image={img} marks={cloudPins} onOpen={noop} onDrop={noop} />} /> },
    { id: 'note', title: 'A pin\'s note open over the viewer', frame: 'screen', render: () => <MediaViewer contained open items={items} index={0} onClose={noop} layer={(img) => <BoardZoomPins image={img} marks={cloudPins} active={1} onOpen={noop} onDrop={noop} note={<BoardPinNote n={1} card={23} text={cloudPins[0]!.text} saved onDone={noop} onRemove={noop} />} />} /> },
    { id: 'focus', title: 'Keyboard focus on a pin', frame: 'screen', render: () => <MediaViewer contained open items={items} index={0} onClose={noop} layer={(img) => <BoardZoomPins image={img} marks={cloudPins} onOpen={noop} onDrop={noop} />} />, force: { selector: '[data-slot="board-zoom-pins"] .pin', pseudo: ['focus-visible'] } },
  ],
  reference: [],
};
export default entry;
