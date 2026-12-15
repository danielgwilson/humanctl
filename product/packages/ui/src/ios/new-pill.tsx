// A pill below the title bar announces new posts while the user reads further down. It drops into view
// with an up arrow and a count, then rises away when the feed inserts the new posts.
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface NewPillProps {
  /** How many posts are held; 0 hides the pill. */
  count: number;
  onPress: () => void;
  /** Inside a frame (the catalog) it sits in its parent instead of the window. */
  contained?: boolean;
}

export function NewPill({ count, onPress, contained = false }: NewPillProps): ReactElement {
  const on = count > 0;
  return (
    <Pressable
      type="button"
      data-slot="new-pill"
      tabIndex={on ? 0 : -1}
      aria-hidden={!on}
      onClick={onPress}
      className={cn('new-pill type-subheadline-emphasized tabular-nums', on && 'is-on', contained && 'is-contained')}
    >
      <Glyph name="up" className="size-glyph-mini" />
      <span>{count === 1 ? '1 new post' : `${count} new posts`}</span>
    </Pressable>
  );
}
