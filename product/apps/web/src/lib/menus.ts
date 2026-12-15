// What a right click, a long press or Shift+F10 offers on a target. Every item runs the function the button or the
// key runs (oneKey in lib/actions.ts, the board's ask), so counts, toasts and Undo stay the same.

import type { ContextMenuItem } from '@humanctl/ui/primitives/context-menu';

import { archivePost, archivedNow, readNow, setRead } from './archive';
import { copyPost, copyReply } from './actions';
import type { PostView } from './api';
import type { BoardDir } from '@humanctl/ui/lib/board-types';

/** A key's name beside an item where there is a keyboard to press it on. */
const key = (k: string): { hint?: string } => (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches ? { hint: k } : {});

/** A feed row and an open post: Mark read or unread (U), Archive or Unarchive (E), Copy as markdown (C), and Select where the feed offers it. */
export function postMenu(p: PostView, onUpdate: (p: PostView) => void, title: string, text: string, onSelect?: () => void): ContextMenuItem[] {
  return [
    { id: 'read', label: readNow(p) ? 'Mark unread' : 'Mark read', ...key('U'), onSelect: () => void setRead(p, !readNow(p), 'toggle', onUpdate, 'menu') },
    { id: 'archive', label: archivedNow(p) ? 'Unarchive' : 'Archive', ...key('E'), onSelect: () => void archivePost(p, !archivedNow(p), onUpdate, { via: 'menu' }) },
    { id: 'copy', label: 'Copy as markdown', ...key('C'), onSelect: () => void copyPost(p, 'md', title, text) },
    ...(onSelect ? [{ id: 'select', label: 'Select', onSelect }] : []),
  ];
}

/** A reply: Copy text. A voice note with no words has none to copy. */
export function replyMenu(text: string): ContextMenuItem[] {
  return text.trim() ? [{ id: 'copy-text', label: 'Copy text', onSelect: () => void copyReply(text) }] : [];
}

const ARROW = { left: '←', right: '→', up: '↑', down: '↓' } as const;

/** Browsing to the previous card never consumes an Undo step. */
export function cardMenu(
  answers: Array<{ dir: BoardDir; label: string }>,
  run: { ask: (dir: BoardDir) => void; skip: () => void; rewind: () => void; canRewind: boolean; rewindLabel: string | undefined; previous?: () => void },
): ContextMenuItem[] {
  return [
    ...answers.map((a): ContextMenuItem => ({ id: `answer-${a.dir}`, label: a.label, ...key(ARROW[a.dir]), onSelect: () => run.ask(a.dir) })),
    { id: 'skip', label: 'Skip', ...key('S'), onSelect: run.skip },
    ...(run.previous ? [{ id: 'previous', label: 'Previous card', ...key(ARROW.left), onSelect: run.previous }] : []),
    ...(run.canRewind && (run.rewindLabel || !run.previous) ? [{ id: 'back', label: run.rewindLabel ?? 'Rewind', ...key('Z'), onSelect: run.rewind }] : []),
  ];
}
