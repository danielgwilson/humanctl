import type { CSSProperties, ReactElement } from 'react';
import { SwipeTray } from '../../src/blocks/swipe-tray';
import type { SwipeKind } from '../../src/blocks/post-swipe';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

/** A row moved one side's width, as a swipe leaves it: to the left Archive shows, to the right Read; full: past the mark. */
const at = (kind: SwipeKind, side: 'archive' | 'read', full = false, folded = false, read = false): ReactElement => {
  const x = full ? 260 : 84;
  return (
    <div className="overflow-hidden py-12">
      <div
        ref={(el) => { if (el) document.documentElement.dataset.swipe = kind; }}
        className={`post-row is-swiped relative${full ? ' is-swipe-full' : ''}${folded ? ' post-fold' : ''}`}
        style={{ '--sw': 1, '--sw-x': x, '--sw-ty': folded ? 24 : 44, '--sw-dx': side === 'archive' ? -x : x, height: folded ? 'var(--size-fold)' : 'calc(var(--size-swipe-button) * 1.6)' } as CSSProperties}
      >
        <div className="h-full bg-fill-default" />
        <SwipeTray kind={kind} read={read} onArchive={noop} onRead={noop} />
      </div>
    </div>
  );
};

const entry: CatalogEntry = {
  item: 'swipe-tray',
  summary: "On touch screens, swipe a feed row left to archive or right to mark it read or unread. The action sits halfway down the visible part of the row. A full swipe widens the button and runs the action. Each device can use buttons, one action per side or blocks. The useRowSwipe hook in blocks/post-swipe.ts moves the row.",
  props: [
    { name: 'kind', type: "'tray' | 'sides' | 'blocks'", description: "This device's design (swipeKind)." },
    { name: 'read', type: 'boolean', description: 'The post shows as read: the right side offers Unread; else Read.' },
    { name: 'onArchive', type: '() => void', description: 'Archive the post.' },
    { name: 'onRead', type: '() => void', description: 'Mark it read, or unread.' },
  ],
  usage: '<PostCard post={fp} swipe={{ kind, read, onArchive, onRead }} /> while that row is swiped.',
  states: [
    { id: 'archive', title: 'Swiped left: Archive open', frame: 'column', render: () => at('tray', 'archive') },
    { id: 'read', title: 'Swiped right: Read open', frame: 'column', render: () => at('tray', 'read') },
    { id: 'unread', title: 'Swiped right on a read post: Unread open', frame: 'column', render: () => at('tray', 'read', false, false, true) },
    { id: 'archive-full', title: 'Past the mark: letting go archives', frame: 'column', render: () => at('tray', 'archive', true) },
    { id: 'folded', title: 'On a folded snoozed line', frame: 'column', render: () => at('tray', 'archive', false, true) },
    { id: 'blocks', title: 'Blocks, swiped left', frame: 'column', render: () => at('blocks', 'archive') },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => at('tray', 'archive'), reducedMotion: true },
  ],
  reference: [],
};
export default entry;
