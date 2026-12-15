import { VoiceNote } from '../../src/blocks/voice-note';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

// A clip as the server measures one: 48 bars from 0 to v (the transcriber's 11 s sample, measured on studio).
const PEAKS = '5tqvtrurre6665rtart7666srstmolkrn87qtrpmkhhrqabg';
// Show the note in the same right-aligned reply bubble as a user message (.reply-bubble).
const bubble = 'flex justify-end px-gutter py-16';

const entry: CatalogEntry = {
  item: 'voice-note',
  summary: 'Your voice reply includes a play or pause button and a 48-bar waveform in the bubble’s text color. Filled bars show playback progress. Tap a bar to seek. The duration switches to elapsed time during playback. After sending, the transcript appears below or the note says no transcript is available.',
  props: [
    { name: 'peaks', type: 'string', description: '48 characters, 0 to v, from the server; empty draws a flat line.' },
    { name: 'seconds', type: 'number', description: 'The clip\'s length.' },
    { name: 'transcript', type: 'string', description: 'The words; empty draws No transcript unless pending.' },
    { name: 'playing', type: 'boolean', description: 'The page\'s one player is on this clip.' },
    { name: 'progress', type: 'number', description: 'How much has played, 0 to 1.' },
    { name: 'at', type: 'number', description: 'Seconds played, shown in place of the length while it plays.' },
    { name: 'pending', type: 'boolean', description: 'Sending: the transcript is not back yet.' },
    { name: 'onToggle', type: '() => void', description: 'Play or pause.' },
    { name: 'onSeek', type: '(fraction: number) => void', description: 'Play from a point on the bars, 0 to 1.' },
  ],
  usage: '<VoiceNote peaks={v.peaks} seconds={v.seconds} transcript={reply.text} playing={on} progress={p} at={t} onToggle={toggle} onSeek={seek} />',
  states: [
    { id: 'transcribed', title: 'With its transcript', frame: 'column', render: () => <div className={bubble}><div className="reply-bubble"><VoiceNote peaks={PEAKS} seconds={11} transcript="And so, my fellow Americans, ask not what your country can do for you, ask what you can do for your country." playing={false} progress={0} onToggle={noop} onSeek={noop} /></div></div> },
    { id: 'playing', title: 'Playing, a third through', frame: 'column', render: () => <div className={bubble}><div className="reply-bubble"><VoiceNote peaks={PEAKS} seconds={11} transcript="Ship it." playing progress={0.34} at={3.7} onToggle={noop} onSeek={noop} /></div></div> },
    { id: 'no-transcript', title: 'No transcript', frame: 'column', render: () => <div className={bubble}><div className="reply-bubble"><VoiceNote peaks={PEAKS} seconds={64} transcript="" playing={false} progress={0} onToggle={noop} onSeek={noop} /></div></div> },
    { id: 'no-bars', title: 'No bars (no ffmpeg) and pending', frame: 'column', render: () => <div className={bubble}><div className="reply-bubble is-pending"><VoiceNote peaks="" seconds={4} transcript="" pending playing={false} progress={0} onToggle={noop} onSeek={noop} /></div></div> },
    { id: 'focus', title: 'Keyboard focus on play', frame: 'column', render: () => <div className={bubble}><div className="reply-bubble"><VoiceNote peaks={PEAKS} seconds={11} transcript="Ship it." playing={false} progress={0} onToggle={noop} onSeek={noop} /></div></div>, force: { selector: '[data-slot="voice-note"] button', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className={bubble}><div className="reply-bubble"><VoiceNote peaks={PEAKS} seconds={11} transcript="Ship it." playing progress={0.5} at={5} onToggle={noop} onSeek={noop} /></div></div>, reducedMotion: true },
  ],
  reference: [],
};
export default entry;
