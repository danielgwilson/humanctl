// Replace the tab bar during selection so every row stays visible. Show the count, Select all or None,
// and actions for Read, Unread, Archive and Cancel.
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';

export interface SelectBarProps {
  /** Posts chosen. */
  count: number;
  /** Rows that Select all would choose. */
  total: number;
  onAll: () => void;
  onNone: () => void;
  onRead: () => void;
  onUnread: () => void;
  onArchive: () => void;
  onCancel: () => void;
  /** An action is on its way: the three actions wait. */
  busy?: boolean;
}

export function SelectBar({ count, total, onAll, onNone, onRead, onUnread, onArchive, onCancel, busy = false }: SelectBarProps): ReactElement {
  const all = total > 0 && count >= total;
  const off = busy || count === 0;
  const btn = 'select-bar-button type-subheadline-emphasized text-tint-text';
  return (
    <div data-slot="select-bar" className="select-bar squircle" role="toolbar" aria-label="Selected posts">
      <div className="select-bar-top">
        <span className="type-subheadline-emphasized" aria-live="polite">{count ? `${count} selected` : 'Select posts'}</span>
        <Pressable type="button" className={btn} onClick={all ? onNone : onAll} disabled={total === 0}>{all ? 'Select none' : 'Select all'}</Pressable>
      </div>
      <div className="select-bar-actions">
        <Pressable type="button" className={btn} onClick={onRead} disabled={off}>Read</Pressable>
        <Pressable type="button" className={btn} onClick={onUnread} disabled={off}>Unread</Pressable>
        <Pressable type="button" className={btn} onClick={onArchive} disabled={off}>Archive</Pressable>
        <Pressable type="button" className={btn} onClick={onCancel}>Cancel</Pressable>
      </div>
    </div>
  );
}
