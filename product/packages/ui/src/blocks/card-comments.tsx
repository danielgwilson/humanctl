// The drawer lists top-level and pinned comments in chronological order under the picture. Both use
// HumanReply from the feed and share a comment bar in the footer. A pinned comment shows its marker number.
// Select a marker to scroll to and outline its comment. Select the comment to outline its marker.
// “Pin a comment” starts placement for one pin (BoardPlacingBar).
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import { TextField } from '../primitives/text-field';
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
  /** One comment being edited in place of its bubble. */
  edit?: CommentEdit | undefined;
}

export interface CommentEdit {
  n: number;
  text: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}

function CommentEditor({ edit, onRemove }: { edit: CommentEdit; onRemove: () => void }): ReactElement {
  const [value, setValue] = useState(edit.text);
  const field = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const blank = value.trim().length === 0;
  // The board enforces the document limit for typed comments and transcripts alike.
  const save = (): void => { if (!blank) edit.onSave(value); };
  // Focus once, with the caret at the end. The sheet keeps the buttons above the keyboard.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useLayoutEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
  }, [value]);
  return (
    <div
      ref={box}
      data-slot="card-comment-edit"
      data-keep-visible=""
      role="group"
      aria-label={`Edit comment ${edit.n}`}
      className="card-comment-edit"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          edit.onCancel();
        }
      }}
    >
      <TextField variant="note" inputRef={field} value={value} onChange={setValue} placeholder="Edit comment" label={`Edit comment ${edit.n}`} onSubmit={save} />
      <div className="card-comment-edit-row type-subheadline">
        <Pressable type="button" className="card-comment-act card-comment-edit-delete" onClick={onRemove}>Delete</Pressable>
        <Pressable type="button" className="card-comment-act" onClick={edit.onCancel}>Cancel</Pressable>
        <Pressable type="button" className="card-comment-act card-comment-edit-save type-subheadline-emphasized text-tint-text" disabled={blank} onClick={save}>Save</Pressable>
      </div>
    </div>
  );
}

export function CardComments({ comments, selected, placing = false, pinnable = true, onSelect, onEdit, onRemove, onPlace, edit }: CardCommentsProps): ReactElement {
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
        // Replacing a comment can reuse its number. Retire any press on the old buttons.
        <div key={JSON.stringify([c.n, c.x, c.y, c.time?.iso, c.text])} data-comment={c.n}>
          {edit?.n === c.n ? <CommentEditor edit={edit} onRemove={() => onRemove(c.n)} /> : <HumanReply
            text={c.text}
            selected={selected === c.n}
            onSelect={() => onSelect(selected === c.n ? null : c.n)}
            time={(
              <span className="card-comment-line type-footnote text-label-secondary">
                {c.x !== undefined ? <b className="card-comment-n" aria-label={`Pin ${c.n}`}>{c.n}</b> : null}
                {c.time ? <time dateTime={c.time.iso} className="tabular-nums">{c.time.label}</time> : null}
                <Pressable type="button" className="card-comment-act" disabled={Boolean(edit)} onClick={() => onEdit(c.n)}>Edit</Pressable>
                <Pressable type="button" className="card-comment-act" onClick={() => onRemove(c.n)}>Delete</Pressable>
              </span>
            )}
          />}
        </div>
      ))}
    </section>
  );
}
