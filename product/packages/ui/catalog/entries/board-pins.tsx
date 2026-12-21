import { useRef, type ReactElement } from 'react';
import { BoardPins, type BoardPinMark } from '../../src/blocks/board-pins';
import { cloud3 } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const marks: BoardPinMark[] = [
  { n: 1, x: 0.3, y: 0.22, text: 'The top arc is too thin at 16 px' },
  { n: 2, x: 0.7, y: 0.5, text: 'Keep this curve' },
  { n: 3, x: 0.5, y: 0.82, text: 'Label overlaps the edge' },
];

/** A picture with its pins over it, as the drawer shows it. */
function Picture({ active, held, focusable = true }: { active?: number; held?: number; focusable?: boolean }): ReactElement {
  const image = useRef<HTMLImageElement | null>(null);
  return (
    <div className="cat-pin-picture relative overflow-hidden rounded-control bg-bg-grouped squircle">
      <img ref={image} src={cloud3} alt="Cloud 3" className="block h-auto w-full" />
      <BoardPins image={image} marks={marks} focusable={focusable} onOpen={noop} {...(active ? { active } : {})} {...(held ? { held } : {})} />
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'board-pins',
  summary: 'Numbered pins over a card\'s picture, at fractions of the picture as drawn so they hold their spot at any size or crop. The pin whose note is open is larger with a ring; the pin in the hand has a halo wider than a fingertip. usePinHold is the hold that moves one; tick() is the haptic tick.',
  props: [
    { name: 'placing', type: 'boolean', description: 'Placing a pin: the picture shows a crosshair.' },
    { name: 'image', type: 'RefObject<HTMLImageElement>', description: 'The picture the pins sit on.' },
    { name: 'marks', type: 'BoardPinMark[]', description: 'The number, position and text of each pin. Pass a revision to cancel a drag if another session changes the comment.' },
    { name: 'active', type: 'number', description: 'The pin whose note is open.' },
    { name: 'held', type: 'number', description: 'The pin in the hand.' },
    { name: 'focusable', type: 'boolean', description: 'Pins in the tab order (the drawer).' },
    { name: 'onOpen', type: '(n) => void', description: 'A pin was tapped, or Enter on it.' },
  ],
  usage: '<BoardPins image={imageRef} marks={pins} onOpen={openNote} />',
  states: [
    { id: 'pins', title: 'Three pins on a picture', frame: 'column', render: () => <Picture /> },
    { id: 'active', title: 'Pin 2\'s note is open', frame: 'column', render: () => <Picture active={2} /> },
    { id: 'held', title: 'Pin 3 in the hand', frame: 'column', render: () => <Picture held={3} /> },
    { id: 'focus', title: 'Keyboard focus on a pin', frame: 'column', render: () => <Picture />, force: { selector: '[data-slot="board-pins"] .pin', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <Picture active={2} />, reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-pins.png', 'phone-956-light/deck-pin-new.png'],
};
export default entry;
