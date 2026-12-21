// A version check can fail after leaving a Board. Keep the notice for
// this reader in this tab. No vote value, pin coordinates or send method.
import { storageKey } from '@humanctl/board/storage';
import { HIDDEN_META, PERSON_META, hiddenFilterHas } from '@humanctl/api/hidden-filter';
import type { BoardView, EarlierFeedback, FeedbackReview } from '@humanctl/board/views';

const PREFIX = storageKey('humanctl:board-review:v1') + ':';
const lifetime = 24 * 60 * 60 * 1000;
const readMeta = (name: string) => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content');
const open = new Map<string, { boardId: string; review: FeedbackReview; stopSaving: () => void }>();

// Reloading on Feed leaves earlier words only in sessionStorage. A
// visibility change evicts that copy too. Only the same reader, board,
// host and voter can recover it, via a permitted board view in this page.
const evicted = new Map<string, string>();
function read(key: string): EarlierFeedback[] {
  const saved = evicted.get(key);
  evicted.delete(key);
  try {
    const item = JSON.parse(saved ?? sessionStorage.getItem(key) ?? 'null') as { at: number; list: EarlierFeedback[] } | null;
    if (!item) return [];
    const age = Date.now() - item.at;
    if (age >= 0 && age < lifetime && Array.isArray(item.list)) {
      return item.list.filter(e => typeof e?.id === 'string' && typeof e.cardId === 'string' && typeof e.text === 'string');
    }
    sessionStorage.removeItem(key);
  } catch { /* Tab storage is optional. */ }
  return [];
}

/** A read refusing this Board also prevents outstanding writes from
 * putting its words back on disk. An authorized reader can resume in memory. */
export function stopSavingReviews(id?: string, signedOut = false): void {
  for (const entry of open.values()) {
    if (id !== undefined && entry.boardId !== id) continue;
    entry.stopSaving();
    if (signedOut) entry.review.forget(entry.review.list());
  }
  if (signedOut) { open.clear(); evicted.clear(); }
  // A refusal can happen on the first load after a restart.
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      try {
        const fields: unknown = JSON.parse(key.slice(PREFIX.length));
        if (Array.isArray(fields) && fields.length === 4) {
          if (id !== undefined && fields[2] !== id) continue;
          if (!signedOut && fields[0] && fields[0] === readMeta(PERSON_META) && !open.has(key)) {
            const value = sessionStorage.getItem(key);
            if (value) evicted.set(key, value);
          }
        }
      } catch { /* An invalid key cannot safely be recovered. */ }
      sessionStorage.removeItem(key);
    }
  } catch { /* storage off */ }
}

export function reviewFor(board: BoardView): FeedbackReview {
  const person = readMeta(PERSON_META);
  const filter = readMeta(HIDDEN_META);
  const key = PREFIX + JSON.stringify([person, board.host, board.boardId, board.voterId]);
  const available = Boolean(person && board.voterId && filter && !board.hidden && !hiddenFilterHas(filter, 'board:' + board.boardId));
  const entry = open.get(key);
  if (entry) {
    if (!available) entry.stopSaving();
    return entry.review;
  }
  const listeners = new Set<() => void>();
  let persist = available;
  let list = persist || evicted.has(key) ? read(key) : [];
  const remove = () => { try { sessionStorage.removeItem(key); } catch { /* storage off */ } };
  const stopSaving = () => { persist = false; remove(); };
  if (!persist) remove();
  const publish = (next: EarlierFeedback[]) => {
    list = next;
    if (!persist || !list.length) remove();
    else {
      try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), list })); }
      catch { remove(); }
    }
    for (const notify of listeners) notify();
  };
  const review: FeedbackReview = {
    list: () => list,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    save(item) {
      if (list.some(e => e.id === item.id)) return;
      publish([...list, item]);
    },
    forget(items) { publish(list.filter(e => !items.includes(e))); },
  };
  open.set(key, { review, stopSaving, boardId: board.boardId });
  return review;
}
