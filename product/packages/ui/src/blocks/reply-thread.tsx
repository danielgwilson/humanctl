// Replies appear in order below an indented divider. Agent replies sit on the left with a tile, name and time.
// User replies appear in tinted bubbles on the right with the time underneath. Dim pending replies and show
// “Sending” for text or “Transcribing” for audio. VoiceNote displays the transcript inside the bubble.
import type { ReactElement, ReactNode } from 'react';
import { AvatarTile } from '../ios/avatar-tile';
import type { PostAuthor } from '../lib/post-types';
import { cn } from '../lib/cn';
import { ContextMenu, type ContextMenuItem } from '../primitives/context-menu';
import { richText } from './post-text';

export interface ThreadReply {
  id: string;
  from: 'human' | 'agent';
  /** The agent's name on an agent reply; the post's agent when absent. */
  name?: string;
  text: string;
  /** A voice reply's VoiceNote, drawn in the bubble in place of the text. */
  voice?: ReactNode;
  /** The reply's context menu items (Copy text); none draws no menu. */
  menu?: ContextMenuItem[];
  /** When, as the feed says it ("6:24 PM") and as an ISO time. */
  time: { label: string; iso: string };
}

export interface ReplyThreadProps {
  replies: ThreadReply[];
  /** A reply's menu opened or closed, including a long press on touch. */
  onMenuOpenChange?: (open: boolean) => void;
  /** The post's sender: its tile and name stand beside an agent's reply. */
  author: PostAuthor;
  /** Pending user reply, as text or a VoiceNote component. */
  sending?: string | { voice: ReactNode };
}

export interface HumanReplyProps {
  text: string;
  voice?: ReactNode;
  /** The line under the bubble: the time, or what a card comment adds to it. */
  time: ReactElement;
  pending?: boolean;
  /** A card comment the person picked (its marker on the picture, or its row): the bubble is outlined. */
  selected?: boolean;
  /** Picking the bubble. Set only where the bubble is a control (a card comment). */
  onSelect?: () => void;
}

/** Reuse the right-aligned user bubble and timestamp for replies in the feed and comments on cards. */
export function HumanReply({ text, voice, time, pending = false, selected = false, onSelect }: HumanReplyProps): ReactElement {
  const bubble = cn('reply-bubble', pending && 'is-pending', selected && 'is-selected', onSelect && 'cursor-pointer');
  return (
    <div className="mt-16 flex flex-col items-end pr-gutter pl-text-indent">
      {voice ? <div className={bubble}>{voice}</div> : <p className={bubble} {...(onSelect ? { onClick: onSelect } : {})}>{text}</p>}
      {time}
    </div>
  );
}

export function ReplyThread({ replies, author, sending, onMenuOpenChange }: ReplyThreadProps): ReactElement | null {
  if (!replies.length && !sending) return null;
  return (
    <section data-slot="reply-thread" aria-label="Replies" className="pb-8">
      <div className="reply-thread-rule" aria-hidden="true" />
      {replies.map((r) => (
        <ContextMenu key={r.id} label="Reply actions" items={r.menu ?? []} onOpenChange={onMenuOpenChange}>
        {r.from === 'human' ? (
          <HumanReply
            text={r.text}
            voice={r.voice}
            time={<time dateTime={r.time.iso} className="mt-4 type-footnote text-label-secondary tabular-nums">{r.time.label}</time>}
          />
        ) : (
          <div className="reply-agent mt-16 px-gutter">
            <AvatarTile mark={author.mark} hue={author.hue} />
            <div className="min-w-0">
              <div className="flex min-w-0 items-baseline justify-between gap-12">
                <span className="min-w-0 truncate type-subheadline"><b className="font-semibold">{r.name ?? author.agent}</b></span>
                <time dateTime={r.time.iso} className="flex-none type-footnote text-label-secondary tabular-nums">{r.time.label}</time>
              </div>
              <p className="mt-2 whitespace-pre-line text-pretty wrap-anywhere">{richText(r.text)}</p>
            </div>
          </div>
        )}
        </ContextMenu>
      ))}
      {typeof sending === 'string' ? <HumanReply text={sending} pending time={<span className="mt-4 type-footnote text-label-secondary">Sending</span>} /> : null}
      {sending && typeof sending === 'object' ? <HumanReply text="" voice={sending.voice} pending time={<span className="mt-4 type-footnote text-label-secondary">Transcribing</span>} /> : null}
    </section>
  );
}
