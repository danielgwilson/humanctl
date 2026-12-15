// Swipe left on a touch screen to reveal Archive or right to reveal Read or Unread, as in iMessage.
// The default tray centers a round button on the visible part of the post. A short swipe leaves it open.
// A full swipe widens it into a capsule and runs the action, as in iOS Mail. The sides style uses a chip
// that follows the edge and fills at the action threshold. The blocks style uses full-height color panels.
// Save and Snooze remain in the bookmark and More controls. Answers, approvals and Seen are separate.
// blocks/post-swipe.ts reads the device preference and moves the row using --sw, --sw-x and --sw-ty.
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';
import type { SwipeKind } from './post-swipe';

export interface SwipeTrayProps {
  kind: SwipeKind;
  /** The post shows as read: the right swipe offers Unread; else Read. */
  read: boolean;
  onArchive: () => void;
  /** Mark read, or unread. */
  onRead: () => void;
}

export function SwipeTray({ read, onArchive, onRead }: SwipeTrayProps): ReactElement {
  const label = read ? 'Unread' : 'Read';
  return (
    <>
      <div data-slot="swipe-tray" className="swipe-tray is-lead">
        <Pressable type="button" tabIndex={-1} aria-label={read ? 'Mark as unread' : 'Mark as read'} onClick={onRead} className="swipe-button is-read">
          <Glyph name={read ? 'bubbleDot' : 'bubble'} className="swipe-glyph" />
          <span>{label}</span>
        </Pressable>
      </div>
      <div data-slot="swipe-tray" className="swipe-tray">
        <Pressable type="button" tabIndex={-1} aria-label="Archive" onClick={onArchive} className="swipe-button is-archive">
          <Glyph name="archive" className="swipe-glyph" />
          <span>Archive</span>
        </Pressable>
      </div>
    </>
  );
}
