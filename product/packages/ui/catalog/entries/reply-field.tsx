import { ReplyField } from '../../src/blocks/reply-field';
import type { CatalogEntry } from '../types';
import { Controlled, noop } from './kit';
import { VoiceRecorder, type RecorderState } from '../../src/blocks/voice-recorder';

const LEVELS = Array.from({ length: 60 }, (_, i) => Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23)));
const mic = { onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onPointerCancel: noop, onKeyDown: noop };
const recording = (state: RecorderState, cancel = false, seconds = 4) => ({ state, cancel, mic, onSend: noop, strip: <VoiceRecorder state={state} cancel={cancel} seconds={seconds} levels={state === 'arm' || state === 'kept' ? [] : LEVELS} onDelete={noop} /> });

const pad = 'p-gutter';
/** Counts sends on the page so tests/keys/reply-field.keys.ts can tell Enter from Cmd or Ctrl+Enter. */
const countSend = (): void => { document.body.dataset.sent = String(Number(document.body.dataset.sent ?? '0') + 1); };

const entry: CatalogEntry = {
  item: 'reply-field',
  summary: 'The reply row: the rounded field, and send once there is text or the microphone while it is empty.',
  props: [
    { name: 'inputRef', type: 'RefObject<HTMLTextAreaElement | null>', description: 'Focus the reply field after restoring a draft.' },
    { name: 'value', type: 'string', description: 'The reply.' },
    { name: 'onChange', type: '(value) => void', description: 'Every change.' },
    { name: 'onSend', type: '() => void', description: 'Send, or Cmd or Ctrl+Enter. Enter adds a line.' },
    { name: 'placeholder', type: 'string', description: '"Reply to Claude Code".' },
    { name: 'onVoice', type: '() => void', description: 'Shows the microphone while empty.' },
    { name: 'busy', type: 'boolean', description: 'Sending.' },
    { name: 'recorder', type: 'ReplyFieldRecorder', description: 'Voice replies: the state, the strip (a VoiceRecorder), the mic\'s pointer and key handlers, and Send. Replaces onVoice.' },
  ],
  usage: '<ReplyField value={reply} onChange={setReply} onSend={send} placeholder="Reply to Codex" onVoice={record} />',
  states: [
    { id: 'empty', title: 'Empty, with the microphone', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" onVoice={noop} /></div> },
    { id: 'typed', title: 'Typed, send on', frame: 'column', render: () => <div className={pad}><Controlled initial="Ship it tonight.">{(v, set) => <ReplyField value={v} onChange={set} onSend={countSend} placeholder="Reply to Claude Code" onVoice={noop} />}</Controlled></div> },
    { id: 'no-voice', title: 'No microphone: send waits disabled', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Codex" /></div> },
    { id: 'voice-ready', title: 'Empty, with the hold-to-record mic', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={{ ...recording('arm'), state: '' }} /></div> },
    { id: 'voice-arm', title: 'Starting: the mic red and larger', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={recording('arm')} /></div> },
    { id: 'voice-hold', title: 'Held', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={recording('hold')} /></div> },
    { id: 'voice-cancel', title: 'Held past the slide: the mic gray', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={recording('hold', true, 6)} /></div> },
    { id: 'voice-lock', title: 'Hands-free: Send voice note', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={recording('lock', false, 3)} /></div> },
    { id: 'voice-kept', title: 'Ready to send', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={recording('kept', false, 12)} /></div> },
    { id: 'voice-reduced-motion', title: 'Held, reduced motion', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" recorder={recording('hold')} /></div>, reducedMotion: true },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => <div className={pad}><ReplyField value="" onChange={noop} onSend={noop} placeholder="Reply to Claude Code" onVoice={noop} /></div>, force: { selector: '[data-slot="text-field"]', pseudo: ['focus-visible', 'focus'] } },
  ],
  reference: ['phone-956-light/item-ask.png', 'phone-956-light/reply-sending.png'],
};
export default entry;
