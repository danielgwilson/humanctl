// A post shows the agent tile, author line and More button, title, ordered blocks, answer or settlement,
// footer and timestamp. In the feed, use up to five lines of the first text block as the summary.
// Show the remaining text blocks when the post opens.
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactElement, ReactNode } from 'react';
import { AvatarTile } from '../ios/avatar-tile';
import { UnreadDot } from '../ios/unread-dot';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';
import { Glyph } from '../icons/glyph';
import { IconButton } from '../primitives/icon-button';
import type { Block, CheckBlock, FeedPost, Hue, LinkBlock } from '../lib/post-types';
import { AnswerButtons, AskText } from './answer-buttons';
import { PostChart } from './post-chart';
import { PostDiff } from './post-diff';
import { PostMedia } from './post-media';
import { PostPage } from './post-page';
import { PostProgress } from './post-progress';
import { PostRows } from './post-rows';
import { PostStats } from './post-stats';
import { PostText } from './post-text';
import { Reactions } from './reactions';
import { AnswerSettle } from './answer-settle';
import { SettledAnswer } from './settled-answer';
import { SwipeTray, type SwipeTrayProps } from './swipe-tray';

export type NarrowBy = 'project' | 'machine' | 'agent';

export interface PostCardProps {
  post: FeedPost;
  /** row: in the feed. open: the post on its own pushed screen, its blocks full width. */
  variant?: 'row' | 'open';
  onOpen?: () => void;
  onChoose?: (optionId: string) => void;
  /** An answer is on its way. */
  sending?: boolean;
  /** The row is being swiped: its tray (blocks/swipe-tray.tsx), drawn beside it. */
  swipe?: SwipeTrayProps;
  /** An answer from this row settling (AnswerSettle): drawn in place of the buttons until its motion has played. */
  settling?: { chosen: string; landed: boolean | null; onDone: () => void };
  onNarrow?: (by: NarrowBy, value: string) => void;
  onOpenImage?: (url: string, index: number, from: HTMLImageElement | null) => void;
  onOpenPage?: (url: string, title: string) => void;
  onReply?: () => void;
  onReact?: (emoji: string) => void;
  /** The add-reaction button was pressed: the Tapback picker anchors to it. */
  onAddReaction?: (anchor: HTMLElement) => void;
  onSave?: () => void;
  /** The more button was pressed: the post menu anchors to it. */
  onMore?: (anchor: HTMLElement) => void;
  /** A snoozed post's Unsnooze, on its folded line. */
  onUnsnooze?: () => void;
  /** Drawn after the blocks on the open post: the Details disclosure, for instance. */
  footer?: ReactNode;
  /** A hidden post's small eye after its time: hides hidden things again (lib/hub-hidden-page.ts:107-114). */
  onHideAgain?: () => void;
  /** Select mode: a box at the row's end; a tap on the row toggles it (shift extends) and no longer opens the post. */
  select?: { selected: boolean; onToggle: (shift: boolean) => void };
}

const CONTROL = 'button, a[href], [role="button"], textarea, input';
const hueStyle = (hue: Hue): CSSProperties => ({ '--hue': `var(--color-project-${hue})` }) as CSSProperties;
const stop = (fn?: () => void) => (e: { stopPropagation: () => void }) => {
  e.stopPropagation();
  fn?.();
};

function WhoLine({ post, onNarrow }: { post: FeedPost; onNarrow?: PostCardProps['onNarrow'] }): ReactElement {
  const { agent, anonymous, project, machine } = post.author;
  // A GitHub post or one from an unknown harness shows its project alone, or only the machine (lib/hub-tiles-page.ts:131-140).
  const named = project && (anonymous || !agent.toLowerCase().includes(project.name.toLowerCase()));
  return (
    <span className="flex min-w-0 flex-1 items-baseline whitespace-nowrap type-subheadline text-label-secondary">
      {anonymous && !named && !post.hidden ? null : (
        <span className="post-who-name block min-w-0 truncate">
          {anonymous ? null : <b className="font-semibold text-label-primary">{agent}</b>}
          {named ? (
            <>
              {anonymous ? null : ' in '}
              <span
                role="button"
                tabIndex={0}
                aria-label={`Posts in ${project.name}`}
                style={post.hidden ? undefined : hueStyle(project.hue)}
                className={post.hidden ? 'post-project post-project-hidden font-semibold' : 'post-project font-semibold'}
                onClick={stop(() => onNarrow?.('project', project.name))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    onNarrow?.('project', project.name);
                  }
                }}
              >
                {post.hidden ? <Glyph name="lock" className="mr-2 post-hidden-lock" /> : null}
                {project.name}
              </span>
            </>
          ) : post.hidden ? (
            // A hidden post with no project to name still carries the lock (lib/hub-tiles-page.ts:139).
            <span className="text-hidden-mark">{anonymous ? null : ' '}<Glyph name="lock" className="post-hidden-lock" /></span>
          ) : null}
        </span>
      )}
      {machine ? (
        <Pressable
          type="button"
          aria-label={`Posts from ${machine.name}`}
          style={hueStyle(machine.hue)}
          onClick={stop(() => onNarrow?.('machine', machine.name))}
          className="post-machine flex-none max-w-machine-label truncate text-left font-semibold"
        >
          <Glyph name={machine.kind} className="inline-block size-glyph-small" />
          {machine.name}
        </Pressable>
      ) : null}
    </span>
  );
}

/** Check and link blocks that follow each other share one grouped box, as today's fact rows do. */
function group(blocks: Block[]): Array<Block | { type: 'rows'; rows: Array<CheckBlock | LinkBlock> }> {
  const out: Array<Block | { type: 'rows'; rows: Array<CheckBlock | LinkBlock> }> = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (b.type === 'check' || b.type === 'link') {
      if (prev && prev.type === 'rows') prev.rows.push(b);
      else out.push({ type: 'rows', rows: [b] });
    } else out.push(b);
  }
  return out;
}

export function PostCard(props: PostCardProps): ReactElement {
  const { post, variant = 'row', onOpen, onChoose, sending, swipe, settling, onNarrow, onOpenImage, onOpenPage, footer } = props;
  const open = variant === 'open';
  let textSeen = 0;
  const body = group(post.blocks).map((b, i) => {
    switch (b.type) {
      case 'text':
        textSeen += 1;
        if (!open && textSeen > 1) return null;
        return <PostText key={i} block={b} clamp={!open} open={open && textSeen === 1} />;
      case 'image':
      case 'images':
        return <PostMedia key={i} block={b} open={open} onOpenImage={onOpenImage} />;
      case 'page':
        // A board's own row (its address is the board's) has no thumbnail.
        return <PostPage key={i} block={b} onOpenPage={onOpenPage} preview={open && !b.url.startsWith('/taste/')} />;
      case 'chart':
        return <PostChart key={i} block={b} />;
      case 'stats':
        return <PostStats key={i} block={b} />;
      case 'rows':
        return <PostRows key={i} blocks={b.rows} />;
      case 'diff':
        return <PostDiff key={i} block={b} open={open} />;
      case 'progress':
        return <PostProgress key={i} block={b} />;
      case 'choices':
        return (
          <div key={i}>
            <AskText block={b} />
            {/* A fact elsewhere in the post can change the decision even with identical options. */}
            {!open && settling ? <AnswerSettle block={b} {...settling} /> : !open && post.needsYou && !post.settled && onChoose ? (
              <AnswerButtons key={JSON.stringify([post.questionVersion, post.title, post.blocks])} block={b} onChoose={onChoose} sending={sending} />
            ) : null}
          </div>
        );
      case 'review':
      case 'blocker':
      case 'question':
        return <AskText key={i} block={b} />;
      default:
        return null;
    }
  });
  const head = (
    <>
      {post.pinned ? (
        <p data-grow="pinned" className="-mt-px mb-px flex items-center gap-4 type-footnote-emphasized text-project-orange">
          <Glyph name="pinOn" className="size-glyph-mini" />
          Pinned
        </p>
      ) : post.woke ? (
        <p className="-mt-px mb-px flex items-center gap-4 type-footnote-emphasized text-project-teal">
          <Glyph name="clock" className="size-glyph-mini" />
          Back from snooze
        </p>
      ) : null}
      <div data-grow="who" className="flex min-w-0 items-baseline justify-between gap-12">
        <WhoLine post={post} onNarrow={onNarrow} />
        {/* In the feed the more button ends the who line; the open post has its own in the bar. */}
        {!open && props.onMore ? (
          <span className="-my-12 -mr-foot-end flex-none self-center">
            <IconButton variant="plain" glyph="more" label="More actions" menu onClick={props.onMore} />
          </span>
        ) : null}
      </div>
    </>
  );
  // The time, under everything. The words take no taps, so Reply and the foot's buttons above keep theirs; a hidden
  // post's eye after the time hides hidden things again, as it followed the time before (lib/hub-hidden-page.ts:107-114).
  const when = (
    <p data-grow="when" className="pointer-events-none mt-4 flex items-center type-footnote text-label-secondary">
      <time dateTime={post.time.iso} className="tabular-nums">{post.time.label}</time>
      {post.hidden && props.onHideAgain ? (
        <Pressable type="button" aria-label="Hide again" title="Hide again" onClick={stop(props.onHideAgain)} className="pointer-events-auto -my-12 grid size-tap-target flex-none place-items-center text-hidden-mark transition-press active:opacity-(--number-press-opacity) pointer-hover:opacity-(--number-hover-dim)">
          <Glyph name="eye" className="size-glyph-compact" />
        </Pressable>
      ) : null}
    </p>
  );

  const tile = (
    <Pressable
      type="button"
      aria-label={`Posts from ${post.author.agent}`}
      onClick={stop(() => onNarrow?.('agent', post.author.agent))}
      className="post-tile relative block size-avatar self-start rounded-preview"
    >
      <AvatarTile mark={post.author.mark} hue={post.author.hue} />
    </Pressable>
  );
  if (open) {
    // The prose under the title shares the text column; every block after it runs full width (lib/hub-page.ts:699-701).
    const lead = post.blocks[0]?.type === 'text' ? 1 : 0;
    return (
      <article data-slot="post-card" data-variant="open" className="post-card px-gutter pt-post-top">
        {tile}
        <div className="min-w-0">
          {head}
          <h1 data-grow="title" className="mt-2 type-title3 text-balance wrap-anywhere">{post.title}</h1>
          {body.slice(0, lead)}
        </div>
        <div className="col-span-full">
          {body.slice(lead)}
          {post.settled ? <SettledAnswer settled={post.settled} /> : null}
          {footer}
          {when}
        </div>
      </article>
    );
  }
  // A snoozed post folds to one dimmed line where it sits; the line is the post, so a tap still opens it
  // (lib/hub-tools-page.ts:82-90, decorate :393-402).
  if (post.snoozedUntil) {
    return (
      <article
        data-slot="post-card"
        data-variant="row"
        data-id={post.id}
        data-snoozed=""
        tabIndex={0}
        aria-label={`${post.author.agent}: ${post.title}, snoozed until ${post.snoozedUntil}`}
        onClick={(e: MouseEvent<HTMLElement>) => {
          if (e.target instanceof Element && e.target.closest(CONTROL) && e.target.closest(CONTROL) !== e.currentTarget) return;
          onOpen?.();
        }}
        onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
          if (e.target !== e.currentTarget || e.key !== 'Enter') return;
          // As the row: the key must not go on to press the open post's Back (lib/hub-motion-page.ts:69-71).
          e.preventDefault();
          onOpen?.();
        }}
        className="post-row post-fold relative flex cursor-pointer items-center px-gutter outline-0 type-subheadline text-label-secondary"
      >
        <span className="post-fold-glyph">
          <Glyph name="clock" className="size-glyph-row" />
        </span>
        <span className="post-fold-title min-w-0 truncate">{post.title}</span>
        <span className="post-fold-until flex-none tabular-nums">until {post.snoozedUntil}</span>
        <Pressable type="button" onClick={stop(props.onUnsnooze)} className="post-fold-action ml-auto flex-none text-tint-text">
          Unsnooze
        </Pressable>
        {swipe ? <SwipeTray {...swipe} /> : null}
      </article>
    );
  }
  return (
    <article
      data-slot="post-card"
      data-variant="row"
      data-id={post.id}
      tabIndex={0}
      aria-label={`${post.author.agent}: ${post.title}`}
      onClick={(e: MouseEvent<HTMLElement>) => {
        // A control inside the row (an answer, Reply, a reaction, a diff file, a link) does its own job and does
        // not also open the post, as on today's page.
        if (e.target instanceof Element && e.target.closest(CONTROL) && e.target.closest(CONTROL) !== e.currentTarget) return;
        if (props.select) { props.select.onToggle(e.shiftKey); return; }
        // A click on release belongs to the chart (lib/hub-page.ts:881). Keep Ctrl-click and selection as before.
        if (!e.ctrlKey && e.target instanceof Element && e.target.closest('[data-slot="post-chart"]')) return;
        onOpen?.();
      }}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
        if (e.target !== e.currentTarget || e.key !== 'Enter') return;
        if (props.select) { e.preventDefault(); props.select.onToggle(e.shiftKey); return; }
        // Opening moves the focus to the post's back button; left alone, the same key press would then press it and
        // close the post again (lib/hub-motion-page.ts:69-71).
        e.preventDefault();
        onOpen?.();
      }}
      style={post.lit === undefined ? undefined : ({ '--lit-ago': Math.round(post.lit) } as CSSProperties)}
      className={cn('post-card post-row relative cursor-pointer px-gutter pt-post-top pb-16 outline-0', props.select?.selected && 'post-selected', post.arrive && 'animate-arrive', post.lit !== undefined && 'animate-lit')}
    >
      {tile}
      {props.select ? (
        <Pressable
          type="button"
          role="checkbox"
          aria-checked={props.select.selected}
          aria-label="Select post"
          onClick={(e) => { e.stopPropagation(); props.select?.onToggle(e.shiftKey); }}
          className="post-select"
        >
          <span className="post-select-box" data-on={props.select.selected ? 'true' : 'false'}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </Pressable>
      ) : null}
      {/* Mark unread posts and posts that still need attention with an iMessage-style dot. */}
      {(post.unread ?? post.needsYou) ? (
        <span className="absolute top-dot-top left-dot-left">
          <UnreadDot {...(post.ring !== undefined ? { ring: post.ring } : {})} />
        </span>
      ) : null}
      <div className="min-w-0">
        {head}
        {/* Without a click listener WebKit can redirect a first-line tap to a filter above.
            Keep the heading a touch target and let the row handle opening or selection once. */}
        <h2 data-grow="title" onClick={() => undefined} className="mt-2 line-clamp-4 type-title3 text-balance wrap-anywhere">{post.title}</h2>
        {body}
        {post.settled && !settling ? <SettledAnswer settled={post.settled} /> : null}
        <Reactions
          reactions={post.reactions ?? []}
          replies={post.replies ?? 0}
          saved={post.saved ?? false}
          onReply={props.onReply}
          replyLabel={post.needsYou && !post.settled && post.blocks.some((b) => b.type === 'choices') ? 'Add condition' : 'Reply'}
          onReact={(emoji) => props.onReact?.(emoji)}
          onAddReaction={(a) => props.onAddReaction?.(a)}
          onSave={props.onSave}
        />
        {when}
      </div>
      {swipe ? <SwipeTray {...swipe} /> : null}
    </article>
  );
}
