import { VoiceRecorder } from '../../src/blocks/voice-recorder';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// A level the meter could have drawn: 40 bars of speech with gaps.
const LEVELS = Array.from({ length: 40 }, (_, i) => Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)));
// Three seconds of a meter at 70 ms: quiet, with a few loud moments.
const EARLY = Array.from({ length: 43 }, (_, i) => ([5, 11, 17, 23, 29, 34, 39, 42].includes(i) ? (i > 30 ? 0.8 : 0.3) : 0));
const row = 'flex items-end gap-8 px-gutter py-16';

const entry: CatalogEntry = {
  item: 'voice-recorder',
  summary: 'Recording replaces the reply field with a status strip. “Starting” appears while the microphone connects. Hold to record and slide left 80 px to see “Release to cancel”. Hands-free recording shows a delete button, a pulsing dot, elapsed time and the live audio level. When stopped, the strip shows “Ready to send”, delete and duration. The mic and Send stay beside the strip.',
  props: [
    { name: 'state', type: "'arm' | 'hold' | 'lock' | 'kept'", description: 'Where the recording is.' },
    { name: 'cancel', type: 'boolean', description: 'Held and slid past 80 px: letting go deletes it.' },
    { name: 'seconds', type: 'number', description: 'The clock.' },
    { name: 'levels', type: 'number[]', description: 'The live level, oldest first, 0 to 1.' },
    { name: 'onDelete', type: '() => void', description: 'The bin.' },
  ],
  usage: '<VoiceRecorder state={rec.state} cancel={rec.cancel} seconds={rec.seconds} levels={rec.levels} onDelete={rec.drop} />',
  states: [
    { id: 'arm', title: 'Starting', frame: 'column', render: () => <div className={row}><VoiceRecorder state="arm" seconds={0} levels={[]} onDelete={noop} /></div> },
    { id: 'hold', title: 'Held', frame: 'column', render: () => <div className={row}><VoiceRecorder state="hold" seconds={4} levels={LEVELS} onDelete={noop} /></div> },
    { id: 'hold-cancel', title: 'Held past the slide', frame: 'column', render: () => <div className={row}><VoiceRecorder state="hold" cancel seconds={6} levels={LEVELS} onDelete={noop} /></div> },
    { id: 'lock', title: 'Hands-free', frame: 'column', render: () => <div className={row}><VoiceRecorder state="lock" seconds={73} levels={LEVELS} onDelete={noop} /></div> },
    { id: 'lock-early', title: 'Hands-free recording after three mostly quiet seconds', frame: 'column', render: () => <div className={row}><VoiceRecorder state="lock" seconds={3} levels={EARLY} onDelete={noop} /></div> },
    { id: 'kept', title: 'Ready to send', frame: 'column', render: () => <div className={row}><VoiceRecorder state="kept" seconds={12} levels={[]} onDelete={noop} /></div> },
    { id: 'focus', title: 'Keyboard focus on the bin', frame: 'column', render: () => <div className={row}><VoiceRecorder state="lock" seconds={9} levels={LEVELS} onDelete={noop} /></div>, force: { selector: '[data-slot="voice-recorder"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className={row}><VoiceRecorder state="lock" seconds={9} levels={LEVELS} onDelete={noop} /></div>, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
