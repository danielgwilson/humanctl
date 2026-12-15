// The drawer lists top-level and pinned comments in chronological order under the picture. Both use
// HumanReply from the feed and share a comment bar in the footer. A pinned comment shows its marker number.
// Select a marker to scroll to and outline its comment. Select the comment to outline its marker.
// “Pin a comment” starts placement for one pin (BoardPlacingBar).
import { useEffect, useRef, type ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import type { BoardComment } from './board-card';
import { HumanReply } from './reply-thread';

export interface CardCommentsProps {
  comments: BoardComment[];
  selected?: number | undefined;
  placing?: boolean | undefined;
  onSelect: (n: number | null) => void;
  onEdit: (n: number) => void;
  onRemove: (n: number) => void;
  /** The card has a picture to put a pin on; without one the thread has no Pin button. */
  pinnable?: boolean;
  onPlace: (on: boolean) => void;
}

export function CardComments({ comments, selected, placing = false, pinnable = true, onSelect, onEdit, onRemove, onPlace }: CardCommentsProps): ReactElement {
  const root = useRef<HTMLElement>(null);
  // A marker picked on the picture brings its comment into view.
  useEffect(() => {
    if (selected) root.current?.querySelector<HTMLElement>(`[data-comment="${selected}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selected]);
  return (
    <section ref={root} data-slot="card-comments" aria-label="Comments" className="card-comments">
      <div className="card-comments-head">
        <span className="type-footnote-emphasized text-label-secondary">Comments</span>
        {pinnable ? <Pressable type="button" className="card-comments-pin type-subheadline-emphasized text-tint-text" aria-pressed={placing} aria-label={placing ? 'Cancel pin' : 'Pin a comment'} aria-keyshortcuts="c" onClick={() => onPlace(!placing)}>
          <Glyph name="pin" className="size-glyph-compact" />
          <span>{placing ? 'Cancel pin' : 'Pin a comment'}</span>
          {placing ? null : <kbd className="card-comments-kbd" aria-hidden="true">C</kbd>}
        </Pressable> : null}
      </div>
      <div className="reply-thread-rule" aria-hidden="true" />
      {comments.map((c) => (
        <div key={c.n} data-comment={c.n}>
          <HumanReply
            text={c.text}
            selected={selected === c.n}
            onSelect={() => onSelect(selected === c.n ? null : c.n)}
            time={(
              <span className="card-comment-line type-footnote text-label-secondary">
                {c.x !== undefined ? <b className="card-comment-n" aria-label={`Pin ${c.n}`}>{c.n}</b> : null}
                {c.time ? <time dateTime={c.time.iso} className="tabular-nums">{c.time.label}</time> : null}
                <Pressable type="button" className="card-comment-act" onClick={() => onEdit(c.n)}>Edit</Pressable>
                <Pressable type="button" className="card-comment-act" onClick={() => onRemove(c.n)}>Delete</Pressable>
              </span>
            )}
          />
        </div>
      ))}
    </section>
  );
}
