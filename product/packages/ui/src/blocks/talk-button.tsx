// The talk track's button on a board, before Results (lib/hub-talk-page.ts:30-43 .hc-talk, talkPaint :49-56): the
// mic in the tint; one tap starts recording and the button becomes a red pulsing dot with the clock on a red wash;
// another tap stops it. Started by a tap and refused, it says "Mic blocked" or "No mic" in gray beside the mic.
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface TalkButtonProps {
  on: boolean;
  /** "0:42" while on. */
  clock?: string;
  /** "Mic blocked" or "No mic" after a refused start. "Audio only" when transcription is unavailable. */
  message?: string;
  onPress: () => void;
}

export function TalkButton({ on, clock = '0:00', message, onPress }: TalkButtonProps): ReactElement {
  return (
    <Pressable
      type="button"
      data-slot="talk-button"
      aria-pressed={on}
      aria-label={on ? 'Stop the talk track' : 'Record a talk track'}
      title={on ? 'Recording. Tap to stop.' : message === 'Audio only' ? 'Your server keeps the audio. Transcription is unavailable, so no comments will be added.' : 'Record while you swipe. Your server keeps audio even without transcription. Tap again to stop.'}
      onClick={onPress}
      className={cn('talk-button type-subheadline-medium tabular-nums', on && 'is-on', !on && message && 'is-message')}
    >
      {on ? <i className="talk-button-dot" aria-hidden="true" /> : <Glyph name="mic" className="size-glyph-header" />}
      {on ? <span>{clock}</span> : message ? <span>{message}</span> : null}
    </Pressable>
  );
}
