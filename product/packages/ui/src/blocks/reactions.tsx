// A post's foot: Reply (or "3 replies") on the left; on the right the reactions, the add-reaction button, save
// and more (lib/hub-page.ts:182-192 .foot, .disc, .rx, .rx-add; lib/hub-tools-page.ts:66-77 .tl-bk, .tl-more).
// On an open post the reactions stand in a row of their own under the post (lib/hub-page.ts:202).
// The add-reaction and more buttons pass themselves, for the Tapback picker and the post menu to anchor to.
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { Glyph } from '../icons/glyph';
import { IconButton } from '../primitives/icon-button';
import { cn } from '../lib/cn';
import type { Reaction } from '../lib/post-types';

export interface ReactionsProps {
  reactions: Reaction[];
  onReact: (emoji: string) => void;
  onAddReaction: (anchor: HTMLElement) => void;
  /** foot: the row under a post in the feed. thread: the reactions alone, under an open post. */
  variant?: 'foot' | 'thread';
  replies?: number;
  onReply?: () => void;
  replyLabel?: string;
  saved?: boolean;
  onSave?: () => void;
  onMore?: (anchor: HTMLElement) => void;
}

function Chip({ r, onReact }: { r: Reaction; onReact: (emoji: string) => void }): ReactElement {
  return (
    <Pressable
      type="button"
      aria-pressed={r.mine}
      aria-label={`${r.emoji}${r.count > 1 ? ` ${r.count}` : ''}${r.mine ? ', yours' : ''}`}
      onClick={() => onReact(r.emoji)}
      className={cn(
        'relative inline-flex h-reaction min-w-reaction items-center justify-center gap-tight rounded-capsule px-reaction-x type-subheadline after:absolute after:-left-6 after:right-0 first:after:-left-hit-reaction after:-inset-y-hit-reaction',
        r.mine ? 'reaction-mine' : 'bg-fill-default',
      )}
    >
      {r.emoji}
      {r.count > 1 ? <b className={cn('type-footnote-emphasized tabular-nums', r.mine ? 'text-tint-text' : 'text-label-secondary')}>{r.count}</b> : null}
    </Pressable>
  );
}

export function Reactions({ reactions, onReact, onAddReaction, variant = 'foot', replies = 0, onReply, replyLabel = 'Reply', saved = false, onSave, onMore }: ReactionsProps): ReactElement {
  const chips = (
    <div className="flex min-w-0 items-center gap-6">
      {reactions.map((r) => (
        <Chip key={r.emoji} r={r} onReact={onReact} />
      ))}
      <span className={variant === 'foot' && onSave ? '-mr-4' : '-mr-8'}>
        <IconButton variant="plain" glyph="smile" label="React" menu onClick={onAddReaction} />
      </span>
      {variant === 'foot' && onSave ? (
        <span className="-mr-4">
          <IconButton variant="plain" glyph={saved ? 'bookmarkOn' : 'bookmark'} label={saved ? 'Saved. Remove from Saved' : 'Save'} pressed={saved} onClick={onSave} />
        </span>
      ) : null}
      {variant === 'foot' && onMore ? (
        <span className="-mr-foot-end">
          <IconButton variant="plain" glyph="more" label="More actions" menu onClick={onMore} />
        </span>
      ) : null}
    </div>
  );
  if (variant === 'thread') {
    return (
      <div data-slot="reactions" className="flex min-h-tap-target items-center gap-6 pt-10 pr-gutter pl-text-indent">
        {chips}
      </div>
    );
  }
  return (
    <div data-slot="reactions" className="-mb-12 mt-2 flex items-center justify-between gap-8">
      <Pressable
        type="button"
        onClick={onReply}
        className={cn('inline-flex h-tap-target items-center gap-6 pr-16 type-subheadline transition-hover', replies ? 'text-tint-text' : 'text-label-secondary pointer-hover:text-label-primary')}
      >
        <Glyph name="bubble" className="size-glyph-row" />
        <span>{replies ? `${replies} ${replies === 1 ? 'reply' : 'replies'}` : replyLabel}</span>
      </Pressable>
      {chips}
    </div>
  );
}
