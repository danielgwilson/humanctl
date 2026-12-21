import { storageKey } from '@humanctl/board/storage';
// Show the cached list and last-open board on repeat visits while fresh data loads, as in lib/feed-copy.ts.
// The cache is display only. Votes, notes and pins still go to the server. Skip the cache if it is over
// a day old, belongs to another user (meta humanctl-person), or the page has no hidden filter.
// Remove boards the filter now hides (board:<id>) from both the screen and the cache.
import { stopSavingReviews } from './board-reviews';
import { HIDDEN_META, PERSON_META, hiddenFilterHas } from '@humanctl/api/hidden-filter';
import type { BoardSummary, BoardView } from '@humanctl/board/views';

const LIST_KEY = storageKey('humanctl:boards-copy:v1');
const BOARD_KEY = storageKey('humanctl:board-copy:v1');
/** A copy older than this is not shown. */
export const COPY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A board bigger than this is not kept: localStorage holds a few MB for the whole origin. */
const BOARD_MAX_CHARS = 1_500_000;
const WRITE_DELAY_MS = 600;

interface ListCopy { v: 1; person: string; at: number; boards: BoardSummary[] }
interface BoardCopy { v: 1; person: string; at: number; boardId: string; view: BoardView }

const meta = (name: string): string | null => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') || null;

function load<T extends { v: 1; person: string; at: number }>(key: string): T | null {
  try {
    const c = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<T> | null;
    return c && c.v === 1 && typeof c.person === 'string' && typeof c.at === 'number' ? (c as T) : null;
  } catch {
    return null;
  }
}

function remove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* storage is off: there is no copy */ }
}

/** The copy as this page may draw it: this person's, under a day old, and the page carries its filter. */
function usable<T extends { person: string; at: number }>(key: string, c: T | null, now: number): T | null {
  if (!c) return null;
  const person = meta(PERSON_META);
  if (!person || meta(HIDDEN_META) === null || c.person !== person || now - c.at > COPY_MAX_AGE_MS || c.at > now + 60_000) {
    // Another person's, or too old: it goes from the device.
    if (person && (c.person !== person || now - c.at > COPY_MAX_AGE_MS)) remove(key);
    return null;
  }
  return c;
}

/** The board list as the first paint may draw it, or null. */
export function bootBoardsCopy(now: number = Date.now()): BoardSummary[] | null {
  const c = usable(LIST_KEY, load<ListCopy>(LIST_KEY), now);
  if (!c || !Array.isArray(c.boards)) return null;
  const filter = meta(HIDDEN_META);
  const boards = c.boards.filter((b) => !b.hidden && !hiddenFilterHas(filter, `board:${b.boardId}`));
  return boards.length ? boards : null;
}

/** Keeps the boards of a read that are not hidden. */
export function writeBoardsCopy(boards: BoardSummary[], now: number = Date.now()): void {
  const person = meta(PERSON_META);
  if (!person) return;
  const shown = boards.filter((b) => !b.hidden);
  try {
    if (!shown.length) remove(LIST_KEY);
    else localStorage.setItem(LIST_KEY, JSON.stringify({ v: 1, person, at: now, boards: shown } satisfies ListCopy));
  } catch {
    remove(LIST_KEY);
  }
}

/** The last-open board, when it is the one asked for. */
export function readBoardCopy(boardId: string, now: number = Date.now()): BoardView | null {
  const c = usable(BOARD_KEY, load<BoardCopy>(BOARD_KEY), now);
  if (!c || c.boardId !== boardId || !c.view || c.view.boardId !== boardId || c.view.hidden || !Array.isArray(c.view.cardList)) return null;
  if (hiddenFilterHas(meta(HIDDEN_META), `board:${boardId}`)) {
    dropBoardCopy(boardId);
    return null;
  }
  return c.view;
}

let pending: ReturnType<typeof setTimeout> | undefined;

/** Keeps the board just read, a moment after the last read of a burst (a live update reads it again each time). */
export function keepBoardCopy(view: BoardView, now: number = Date.now()): void {
  const person = meta(PERSON_META);
  clearTimeout(pending);
  if (!person) return;
  if (view.hidden) { remove(BOARD_KEY); return; }
  pending = setTimeout(() => {
    try {
      const text = JSON.stringify({ v: 1, person, at: now, boardId: view.boardId, view } satisfies BoardCopy);
      if (text.length > BOARD_MAX_CHARS) remove(BOARD_KEY);
      else localStorage.setItem(BOARD_KEY, text);
    } catch {
      remove(BOARD_KEY);
    }
  }, WRITE_DELAY_MS);
}

/** The board is gone, hidden or refused: no copy of it stays. */
export function dropBoardCopy(boardId: string): void {
  stopSavingReviews(boardId);
  clearTimeout(pending);
  if (load<BoardCopy>(BOARD_KEY)?.boardId === boardId) remove(BOARD_KEY);
}

/** A refused board must also disappear from the cached list. */
export function hideBoardCopy(boardId: string): void {
  dropBoardCopy(boardId);
  remove(LIST_KEY);
}

/** Signed out: nothing of this person stays on the device. */
export function dropBoardsCopies(): void {
  stopSavingReviews(undefined, true);
  clearTimeout(pending);
  remove(LIST_KEY);
  remove(BOARD_KEY);
}
