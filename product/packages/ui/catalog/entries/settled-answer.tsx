import { SettledAnswer } from '../../src/blocks/settled-answer';
import type { CatalogEntry } from '../types';

const entry: CatalogEntry = {
  item: 'settled-answer',
  summary: 'A settled ask shows a summary in place of its buttons, with a check mark if you answered it.',
  props: [{ name: 'settled', type: 'Settled', description: 'text, an optional note, and whether it gets the check.' }],
  usage: '<SettledAnswer settled={{ text: "You chose Studio", note, checked: true }} />',
  states: [
    { id: 'chosen', title: 'An option you chose', frame: 'column', render: () => <div className="px-gutter pb-12"><SettledAnswer settled={{ text: 'You chose Studio', note: 'Studio. It matches the sign on the door.', checked: true }} /></div> },
    { id: 'closed', title: 'The agent closed it', frame: 'column', render: () => <div className="px-gutter pb-12"><SettledAnswer settled={{ text: 'Closed, the agent took Wait for Monday', checked: false }} /></div> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', reducedMotion: true, render: () => <div className="px-gutter pb-12"><SettledAnswer settled={{ text: 'You chose Studio', checked: true }} /></div> },
  ],
  reference: ['phone-956-light/feed-settled.png'],
};
export default entry;
