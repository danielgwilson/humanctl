import { HiddenLock } from '../../src/blocks/hidden-lock';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const offNote = { before: 'Each time hidden things are shown in a browser, the device checks it is you. It does not cover agents, which read humanctl from the command line.' };
const onNote = { before: 'Set up on iPhone · Safari, Mac · Chrome. If the passkey is lost, run ', command: 'humanctl-server lock off', after: ' on the machine that runs humanctl.' };

const entry: CatalogEntry = {
  item: 'hidden-lock',
  summary: 'Under the Hidden panel while hidden things show: "Ask for Face ID" with its state and a switch in the hidden color, Add this device while the lock is on, and a note that names the devices and the way back.',
  props: [
    { name: 'word', type: 'string', description: 'What the device calls its check: Face ID, Touch ID, Windows Hello.' },
    { name: 'on', type: 'boolean', description: 'The lock is on.' },
    { name: 'disabled', type: 'boolean', description: 'Until the state is known, and while off on a page that can not ask.' },
    { name: 'canAdd', type: 'boolean', description: 'Add this device shows.' },
    { name: 'note', type: '{ before, command?, after? }', description: 'The note under the group, with a command as code.' },
    { name: 'onToggle', type: '() => void', description: 'The switch.' },
    { name: 'onAdd', type: '() => void', description: 'Add this device.' },
  ],
  usage: '<HiddenLock word="Face ID" on={lock.on} canAdd={lock.on && can} note={note} onToggle={toggleLock} onAdd={addLockDevice} />',
  states: [
    { id: 'off', title: 'Off', frame: 'column', render: () => <div className="pb-12"><HiddenLock word="Face ID" on={false} note={offNote} onToggle={noop} /></div> },
    { id: 'on', title: 'On, with Add this device', frame: 'column', render: () => <div className="pb-12"><HiddenLock word="Face ID" on canAdd note={onNote} onToggle={noop} onAdd={noop} /></div> },
    { id: 'disabled', title: 'An address that can not ask', frame: 'column', render: () => <div className="pb-12"><HiddenLock word="Touch ID" on={false} disabled note={{ before: 'This address can not ask for a passkey. Open humanctl by its https name to set the lock up.' }} onToggle={noop} /></div> },
    { id: 'focus', title: 'Keyboard focus on the switch', frame: 'column', render: () => <div className="pb-12"><HiddenLock word="Face ID" on={false} note={offNote} onToggle={noop} /></div>, force: { selector: '[data-slot="hidden-lock"] [role="switch"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className="pb-12"><HiddenLock word="Face ID" on canAdd note={onNote} onToggle={noop} onAdd={noop} /></div>, reducedMotion: true },
  ],
  reference: ['phone-956-light/taste-hidden-open.png'],
};
export default entry;
