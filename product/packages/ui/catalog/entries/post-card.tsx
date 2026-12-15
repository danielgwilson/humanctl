import { PostCard } from '../../src/blocks/post-card';
import { blockedSignIn, bookingFlow, deploysChart, depositAsk, importerProgress, longTitle, membersSettled, pinnedChecklist, radarAsk, servingsFix } from '../fixtures/feed';
import type { FeedPost } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const row = (post: FeedPost, sending = false) => () => (
  <PostCard post={post} onOpen={noop} onChoose={noop} sending={sending} onSave={noop} onMore={noop} onNarrow={noop} />
);

const entry: CatalogEntry = {
  item: 'post-card',
  summary: 'A post: tile, who line, time, title, its blocks in order, the answer or the settled line, and the foot. In the feed, or open on its own screen.',
  props: [
    { name: 'onUnsnooze', type: '() => void', description: 'A snoozed post\'s Unsnooze on its folded line (post.snoozedUntil folds it; post.woke tags it Back from snooze).' },
    { name: 'post', type: 'FeedPost', description: 'The post.' },
    { name: 'variant', type: '"row" | "open"', description: 'row in the feed; open on its own screen with its blocks full width.' },
    { name: 'onOpen', type: '() => void', description: 'Tap or Enter on the row.' },
    { name: 'onChoose', type: '(optionId: string) => void', description: 'An answer button.' },
    { name: 'sending', type: 'boolean', description: 'An answer is on its way.' },
    { name: 'settling', type: '{ chosen: string; landed: boolean | null; onDone: () => void }', description: 'An answer from this row settling: AnswerSettle in place of the buttons until its motion has played (lib/hub-settle-page.ts).' },
    { name: 'swipe', type: 'SwipeTrayProps', description: 'Actions that appear beside the row during a swipe. See blocks/swipe-tray.tsx.' },
    { name: 'onNarrow', type: '(by, value) => void', description: 'The tile, project or machine narrows the feed.' },
    { name: 'onOpenImage', type: '(url, index) => void', description: 'A picture was tapped.' },
    { name: 'onOpenPage', type: '(url) => void', description: 'A page row was tapped.' },
    { name: 'onReply', type: '() => void', description: 'Reply in the foot.' },
    { name: 'onReact', type: '(emoji) => void', description: 'A reaction chip.' },
    { name: 'onAddReaction', type: '() => void', description: 'The add-reaction button.' },
    { name: 'onSave', type: '() => void', description: 'Save.' },
    { name: 'onMore', type: '() => void', description: 'More actions.' },
    { name: 'select', type: '{ selected: boolean; onToggle: (shift: boolean) => void }', description: 'Select mode: a box at the row\'s end; a tap on the row toggles it and does not open the post.' },
    { name: 'footer', type: 'ReactNode', description: 'On the open post, after the blocks.' },
    { name: 'onHideAgain', type: '() => void', description: "A hidden post's eye after its time; post.hidden draws the project name in the hidden color with a lock." },
  ],
  usage: '<PostCard post={post} onOpen={() => open(post.id)} onChoose={(id) => answer(post.id, id)} />',
  states: [
    { id: 'pinned', title: 'Pinned, with a check', frame: 'column', render: row(pinnedChecklist) },
    { id: 'snoozed', title: 'Snoozed: one dimmed line with Unsnooze', frame: 'column', render: row({ ...deploysChart, snoozedUntil: 'tomorrow 9:00 AM' }) },
    { id: 'woke', title: 'Back from snooze', frame: 'column', render: row({ ...deploysChart, woke: true }) },
    { id: 'needs-you', title: 'Needs you: a picture and two answers', frame: 'column', render: row(radarAsk) },
    { id: 'sending', title: 'Answer sending', frame: 'column', render: row(radarAsk, true) },
    { id: 'blocked', title: 'Blocked', frame: 'column', render: row(blockedSignIn) },
    { id: 'progress', title: 'Progress', frame: 'column', render: row(importerProgress) },
    { id: 'settled', title: 'Settled', frame: 'column', render: row(membersSettled) },
    { id: 'diff', title: 'A check and a diff', frame: 'column', render: row(servingsFix) },
    { id: 'chart', title: 'A chart and its figures', frame: 'column', render: row(deploysChart) },
    { id: 'pictures', title: 'Three pictures, replies and reactions', frame: 'column', render: row(bookingFlow) },
    { id: 'long', title: 'Long names, title and summary', frame: 'column', render: row(longTitle) },
    { id: 'select-off', title: 'Select mode, not chosen', frame: 'column', render: () => <PostCard post={pinnedChecklist} onOpen={noop} onSave={noop} onMore={noop} onNarrow={noop} select={{ selected: false, onToggle: noop }} /> },
    { id: 'select-on', title: 'Select mode, chosen', frame: 'column', render: () => <PostCard post={pinnedChecklist} onOpen={noop} onSave={noop} onMore={noop} onNarrow={noop} select={{ selected: true, onToggle: noop }} /> },
    { id: 'hover', title: 'Hover', frame: 'column', devices: ['laptop'], render: row(pinnedChecklist), force: { selector: '[data-slot="post-card"]', pseudo: ['hover'] } },
    { id: 'hidden', title: 'A hidden post while hidden things show', frame: 'column', render: () => <PostCard post={{ ...pinnedChecklist, pinned: false, hidden: true }} onOpen={noop} onSave={noop} onMore={noop} onNarrow={noop} onHideAgain={noop} /> },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: row(pinnedChecklist), force: { selector: '[data-slot="post-card"]', pseudo: ['focus-visible'] } },
    { id: 'open', title: 'Open', frame: 'column', render: () => <PostCard post={depositAsk} variant="open" /> },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: row(pinnedChecklist), reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/feed-needs-you.png', 'phone-956-light/feed-blocked-note.png', 'phone-956-light/feed-settled.png', 'phone-956-light/item-ask.png', 'laptop-797-light/feed-top.png'],
};
export default entry;
