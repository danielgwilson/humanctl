// Place the dot at the tile’s top right. After the initial load, pulse it three times over 4.5 seconds
// when a post starts needing attention, arrives needing attention or returns from a snooze.
import type { CSSProperties, ReactElement } from 'react';
import { cn } from '../lib/cn';

export interface UnreadDotProps {
  /** The dot's tooltip and accessible name. */
  label?: string;
  /** Ringing: how many ms ago the ring started, so a list drawn again mid-ring picks it up where it was. */
  ring?: number;
}

export function UnreadDot({ label = 'Needs you', ring }: UnreadDotProps): ReactElement {
  return (
    <i
      data-slot="unread-dot"
      role="img"
      aria-label={label}
      title={label}
      style={ring === undefined ? undefined : ({ '--ring-ago': Math.round(ring) } as CSSProperties)}
      className={cn('unread-dot relative block size-unread-dot rounded-capsule bg-tint-text', ring !== undefined && 'after:animate-dot-ring')}
    />
  );
}
