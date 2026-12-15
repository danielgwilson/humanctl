// Display the page’s shared audio player state in a reply bubble. The 48-bar waveform shows progress
// and supports tap-to-seek. Show elapsed time during playback, otherwise the clip duration. Include
// the transcript or “No transcript” when unavailable.
import type { CSSProperties, MouseEvent, ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';

const BARS = 48;

/** "0:07", "4:59". */
export const voiceClock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Bar heights on a 24 unit box from the server's peaks (0 to v); a flat middle line when there are none. */
export function voiceBars(peaks: string): number[] {
  return Array.from({ length: BARS }, (_, i) => {
    const v = peaks ? parseInt(peaks[Math.min(peaks.length - 1, Math.floor((i * peaks.length) / BARS))] ?? '0', 32) || 0 : 8;
    return 3 + (v / 31) * 21;
  });
}

function Wave({ bars, className }: { bars: number[]; className: string }): ReactElement {
  return (
    <svg className={className} viewBox={`0 0 ${BARS * 4} 24`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((h, i) => <rect key={i} x={i * 4} y={((24 - h) / 2).toFixed(1)} width="2.4" height={h.toFixed(1)} rx="1.2" />)}
    </svg>
  );
}

export interface VoiceNoteProps {
  peaks: string;
  seconds: number;
  /** The transcript; empty draws "No transcript", unless the note is still on its way. */
  transcript: string;
  playing: boolean;
  /** 0 to 1 of the clip played. */
  progress: number;
  /** Seconds played, shown in place of the length while it plays. */
  at?: number;
  /** A note being sent: its words are not back yet. */
  pending?: boolean;
  onToggle: () => void;
  /** A tap on the bars: where, from 0 to 1. */
  onSeek: (fraction: number) => void;
}

export function VoiceNote({ peaks, seconds, transcript, playing, progress, at, pending = false, onToggle, onSeek }: VoiceNoteProps): ReactElement {
  const bars = voiceBars(peaks);
  const seek = (e: MouseEvent<HTMLButtonElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    onSeek(r.width ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0);
  };
  return (
    <div data-slot="voice-note">
      <div className="flex min-w-0 items-center gap-10">
        <Pressable type="button" onClick={onToggle} aria-label={`${playing ? 'Pause' : 'Play'} voice note, ${voiceClock(seconds)}`} className="voice-note-play">
          <Glyph name={playing ? 'pause' : 'play'} className="size-glyph-compact" />
        </Pressable>
        <Pressable type="button" onClick={seek} aria-label="Play from here" tabIndex={-1} className="voice-note-wave" style={{ '--p': `${Math.round(Math.max(0, Math.min(1, progress)) * 1000) / 10}%` } as CSSProperties}>
          <Wave bars={bars} className="voice-note-bars is-rest" />
          <Wave bars={bars} className="voice-note-bars is-played" />
        </Pressable>
        <time className="voice-note-time type-footnote-emphasized tabular-nums">{voiceClock(playing && at !== undefined && at > 0 ? at : seconds)}</time>
      </div>
      {transcript ? <p className="mt-6 whitespace-pre-line">{transcript}</p> : pending ? null : <p className="voice-note-none mt-6 type-subheadline">No transcript</p>}
    </div>
  );
}
