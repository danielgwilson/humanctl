import { TalkButton } from '../../src/blocks/talk-button';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const entry: CatalogEntry = {
  item: 'talk-button',
  summary: 'Tap the microphone once to start recording and again to stop. A pulsing red dot and a timer indicate active recording. The button also shows microphone errors and warns when the server can only save audio.',
  props: [
    { name: 'on', type: 'boolean', description: 'Recording.' },
    { name: 'clock', type: 'string', description: '"0:42" while on.' },
    { name: 'message', type: 'string', description: '"Mic blocked", "No mic" or "Audio only" (the server cannot transcribe).' },
    { name: 'onPress', type: '() => void', description: 'Start or stop.' },
  ],
  usage: '<TalkButton on={talk.on} clock={talk.clock} message={talk.message} onPress={talk.toggle} />',
  states: [
    { id: 'off', title: 'Ready', frame: 'inline', render: () => <TalkButton on={false} onPress={noop} /> },
    { id: 'on', title: 'Recording', frame: 'inline', render: () => <TalkButton on clock="1:07" onPress={noop} /> },
    { id: 'blocked', title: 'Mic blocked', frame: 'inline', render: () => <TalkButton on={false} message="Mic blocked" onPress={noop} /> },
    { id: 'audio-only', title: 'No transcriber', frame: 'inline', render: () => <TalkButton on={false} message="Audio only" onPress={noop} /> },
    { id: 'focus', title: 'Keyboard focus', frame: 'inline', render: () => <TalkButton on={false} onPress={noop} />, force: { selector: '[data-slot="talk-button"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => <TalkButton on clock="0:12" onPress={noop} />, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
