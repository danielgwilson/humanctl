import { Sheet } from '../../src/ios/sheet';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const body = (
  <>
    <small className="block type-footnote text-label-secondary">Clouds · #23</small>
    <p className="mt-10">Weather first, water second.</p>
  </>
);

const entry: CatalogEntry = {
  item: 'sheet',
  summary: 'A sheet from the bottom with a grip and a round close button, swiped down to dismiss; centered from 600 px; a panel beside the content from 1000 px. Base UI Drawer. No centered modal.',
  props: [
    { name: 'open', type: 'boolean', description: 'Shown.' },
    { name: 'onOpenChange', type: '(open: boolean) => void', description: 'Close by swipe, Escape, the scrim or the button.' },
    { name: 'title', type: 'string', description: 'The accessible name.' },
    { name: 'children', type: "ReactNode | ((mode: 'sheet' | 'panel') => ReactNode)", description: 'The scrolled content, optionally drawn for the resolved presentation.' },
    { name: 'footer', type: 'ReactNode', description: 'Pinned at the bottom: a note, answers.' },
    { name: 'closeLabel', type: 'string', description: '"Close" by default.' },
    { name: 'presentation', type: '"auto" | "sheet" | "panel"', description: 'auto is a sheet below 1000 px and a panel from 1000 px.' },
  ],
  usage: '<Sheet open={open} onOpenChange={setOpen} title="Details">...</Sheet>',
  states: [
    { id: 'open', title: 'Open', frame: 'screen', render: () => <Sheet open onOpenChange={noop} title="Details">{body}</Sheet> },
    { id: 'panel', title: 'Panel beside the content', frame: 'screen', devices: ['laptop'], render: () => <Sheet open onOpenChange={noop} title="Details" presentation="panel">{body}</Sheet> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'screen', render: () => <Sheet open onOpenChange={noop} title="Details">{body}</Sheet>, force: { selector: '[data-slot="sheet"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => <Sheet open onOpenChange={noop} title="Details">{body}</Sheet>, reducedMotion: true },
    { id: 'open-800', title: 'Open at 800 px: the bottom sheet, not a centered dialog', frame: 'screen', render: () => <Sheet open onOpenChange={noop} title="Details">{body}</Sheet>, devices: ['tablet'] },
  ],
  reference: ['phone-956-light/deck-details.png', 'laptop-797-light/deck-four.png'],
};
export default entry;
