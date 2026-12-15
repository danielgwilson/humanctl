import type { ReactElement } from 'react';
import { Toast } from '../../src/ios/toast';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const frame = (el: ReactElement) => <div className="relative h-full min-h-dvh">{el}</div>;

const entry: CatalogEntry = {
  item: 'toast',
  summary: 'One line at the foot of the screen for 3 seconds, with an optional button (lib/hub-page.ts:262-266). Higher over an open post; near the bottom from 900 px.',
  props: [
    { name: 'message', type: 'string | null', description: 'The line; null hides it.' },
    { name: 'action', type: '{ label: string; onPress: () => void }', description: 'A button after the line.' },
    { name: 'raised', type: 'boolean', description: 'An open post is on screen: sit above its answer strip.' },
    { name: 'contained', type: 'boolean', description: 'Sit in the parent (the catalog).' },
  ],
  usage: '<Toast message={toast} raised={postOpen} />',
  states: [
    { id: 'line', title: 'A refused answer', frame: 'screen', render: () => frame(<Toast contained message="Already closed somewhere else" />) },
    { id: 'long', title: 'A long line wraps', frame: 'screen', render: () => frame(<Toast contained message="Not sent: this account has no voter id yet; run the install, then answer again" />) },
    { id: 'action', title: 'With a button', frame: 'screen', render: () => frame(<Toast contained message="Snoozed until 9:00 AM" action={{ label: 'Undo', onPress: noop }} />) },
    { id: 'raised', title: 'Over an open post', frame: 'screen', render: () => frame(<Toast contained raised message="Not sent: the server answered 500" />) },
    { id: 'focus-keys', title: 'Keyboard focus on its button', frame: 'screen', render: () => frame(<Toast contained message="Snoozed until 9:00 AM" action={{ label: 'Undo', onPress: noop }} />), force: { selector: '.toast-action', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'screen', render: () => frame(<Toast contained message="Already answered somewhere else" />), reducedMotion: true },
  ],
  reference: ['phone-956-light/answer-refused.png', 'phone-956-light/mark-failed.png'],
};
export default entry;
