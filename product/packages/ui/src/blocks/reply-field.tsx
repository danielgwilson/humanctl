// The reply row at the foot of an open post: the capsule field, then send
// once there is text, or the microphone while it is empty (lib/hub-page.ts:211-221 .reply-f, renderStrip :745-755;
// lib/hub-voice-page.ts:21-24 .mic). While a voice note records (recorder), the strip takes the field's place and the
// field stays focused but invisible, so a phone's keyboard does not close and move the mic from under the finger; the
// mic is red at 1.28 scale while it arms or is held, gray past the slide to cancel, and gives way to Send ("Send voice
// note") once the note is hands-free or waiting (lib/hub-voice-page.ts:25-30, voSet :82-89).
import type { PointerEvent, KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import { Pressable } from '../primitives/pressable';
import { Glyph } from '../icons/glyph';
import { IconButton, iconButtonVariants } from '../primitives/icon-button';
import { TextField } from '../primitives/text-field';
import { cn } from '../lib/cn';
import type { RecorderState } from './voice-recorder';

/** A voice note on its way: the strip, the mic's own handlers, and Send. */
export interface ReplyFieldRecorder {
  state: RecorderState | '';
  /** Held past the slide to cancel. */
  cancel?: boolean;
  /** A VoiceRecorder, shown in the field's place while state is set. */
  strip: ReactNode;
  mic: {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => void;
    onPointerCancel: (e: PointerEvent<HTMLButtonElement>) => void;
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
  };
  onSend: () => void;
}

export interface ReplyFieldProps {
  /** Focus the field when a person restores a draft. */
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  /** "Reply to Claude Code". */
  placeholder: string;
  /** Shows the microphone while the field is empty. */
  onVoice?: () => void;
  /** While an answer or reply is on its way. */
  busy?: boolean;
  /** Voice replies: replaces onVoice with hold to record, tap for hands-free, and the strip. */
  recorder?: ReplyFieldRecorder;
}

export function ReplyField({ inputRef, value, onChange, onSend, placeholder, onVoice, busy = false, recorder }: ReplyFieldProps): ReactElement {
  const typed = value.trim().length > 0;
  const rec = recorder?.state ?? '';
  const noteReady = rec === 'lock' || rec === 'kept';
  // Keep consuming Cmd/Ctrl+Enter while Send is disabled. Plain Enter still starts a line.
  const submit = !rec && (typed || busy) ? () => { if (!busy) onSend(); } : undefined;
  return (
    <div data-slot="reply-field" data-recording={rec || undefined} className={cn('flex items-end gap-8', rec && 'reply-field-recording')}>
      <TextField variant="reply" inputRef={inputRef} value={value} onChange={rec ? () => undefined : onChange} placeholder={placeholder} onSubmit={submit} />
      {rec ? recorder?.strip : null}
      {rec && noteReady ? <IconButton variant="send" glyph="up" label="Send voice note" disabled={busy} onClick={recorder?.onSend} /> : null}
      {recorder && !typed && !noteReady ? (
        <Pressable
          type="button"
          aria-label={rec === 'arm' ? 'Cancel starting this voice note' : 'Record a voice note'}
          title={rec === 'arm' ? 'Tap again to cancel' : 'Hold to record, or tap to start'}
          onContextMenu={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          {...recorder.mic}
          className={cn(iconButtonVariants({ variant: 'voice' }), 'reply-field-mic', (rec === 'arm' || rec === 'hold') && 'is-held', rec === 'hold' && recorder.cancel && 'is-cancel')}
        >
          <Glyph name="mic" className="pointer-events-none size-glyph-large" />
        </Pressable>
      ) : null}
      {rec || (recorder && !typed) ? null : onVoice && !typed ? (
        <IconButton variant="voice" glyph="mic" label="Record a voice reply" onClick={onVoice} />
      ) : (
        <IconButton variant="send" glyph="up" label="Send reply" title="Send (Cmd or Ctrl+Enter)" shortcut="Control+Enter Meta+Enter" disabled={!typed || busy} onClick={onSend} />
      )}
    </div>
  );
}
