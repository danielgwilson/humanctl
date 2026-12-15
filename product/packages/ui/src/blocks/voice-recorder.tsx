// The strip that takes the reply field's place while a voice note is recorded (lib/hub-voice-page.ts:31-44 .vx,
// voStripHtml :76, voSet :82-90): the bin once it is hands-free or waiting, a dot (red and pulsing while it
// records), the clock, the live level, and a hint. States, as today's:
//   arm   waiting for the microphone: "Starting"
//   hold  recording under a held finger: "Slide left to cancel", or "Release to cancel" past 80 px
//   lock  recording hands-free: the bin and the clock, no hint
//   kept  stopped and waiting for Send: the bin, the length, "Ready to send"
// The mic and Send stay in the reply row (reply-field); Send reads "Send voice note" while a note is here.
import type { CSSProperties, ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';
import { voiceClock } from './voice-note';

export type RecorderState = 'arm' | 'hold' | 'lock' | 'kept';

export interface VoiceRecorderProps {
  state: RecorderState;
  /** Past the slide to cancel, while held. */
  cancel?: boolean;
  seconds: number;
  /** The live level, oldest first, each 0 to 1; the newest bars at the right. */
  levels: number[];
  onDelete: () => void;
}

const HINT: Record<RecorderState, string> = { arm: 'Starting', hold: 'Slide left to cancel', lock: '', kept: 'Ready to send' };

export function VoiceRecorder({ state, cancel = false, seconds, levels, onDelete }: VoiceRecorderProps): ReactElement {
  const hint = state === 'hold' && cancel ? 'Release to cancel' : HINT[state];
  const live = state === 'hold' || state === 'lock';
  return (
    <div data-slot="voice-recorder" data-state={state} className="voice-recorder" role="status" aria-label={`Voice note, ${voiceClock(seconds)}${hint ? `, ${hint}` : ''}`}>
      {state === 'lock' || state === 'kept' ? (
        <Pressable type="button" onClick={onDelete} aria-label="Delete the recording" className="voice-recorder-bin">
          <Glyph name="bin" className="size-glyph-compact" />
        </Pressable>
      ) : null}
      <i className={cn('voice-recorder-dot', live && 'is-live')} aria-hidden="true" />
      <time className="voice-recorder-clock type-body font-medium text-label-secondary tabular-nums">{voiceClock(state === 'arm' ? 0 : seconds)}</time>
      {/* The newest bars at the right, 3 px at a 5 px pitch; the oldest leave on the left (voDraw). */}
      <span className="voice-recorder-level" aria-hidden="true">
        {levels.map((l, i) => <i key={i} style={{ '--l': Math.max(0, Math.min(1, l)) } as CSSProperties} />)}
      </span>
      {hint ? <span className={cn('flex-none type-subheadline whitespace-nowrap', state === 'hold' && cancel ? 'text-status-alert' : 'text-label-secondary')}>{hint}</span> : null}
    </div>
  );
}
