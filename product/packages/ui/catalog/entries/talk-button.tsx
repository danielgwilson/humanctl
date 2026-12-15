import { TalkButton } from '../../src/blocks/talk-button';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'talk-button',
  summary: 'The talk track\'s button before Results on a board: the mic in the tint; while it records, a red pulsing dot and the clock on a red wash; after a refused start, "Mic blocked" or "No mic" in gray. One tap starts, another stops.',
  props: [
    { name: 'on', type: 'boolean', description: 'Recording.' },
    { name: 'clock', type: 'string', description: '"0:42" while on.' },
    { name: 'message', type: 'string', description: '"Mic blocked" or "No mic".' },
    { name: 'onPress', type: '() => void', description: 'Start or stop.' },
  ],
  usage: '<TalkButton on={talk.on} clock={talk.clock} message={talk.message} onPress={talk.toggle} />',
  states: [
    { id: 'off', title: 'Ready', frame: 'inline', render: () => <TalkButton on={false} onPress={noop} /> },
    { id: 'on', title: 'Recording', frame: 'inline', render: () => <TalkButton on clock="1:07" onPress={noop} /> },
    { id: 'blocked', title: 'Mic blocked', frame: 'inline', render: () => <TalkButton on={false} message="Mic blocked" onPress={noop} /> },
    { id: 'focus', title: 'Keyboard focus', frame: 'inline', render: () => <TalkButton on={false} onPress={noop} />, force: { selector: '[data-slot="talk-button"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => <TalkButton on clock="0:12" onPress={noop} />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
