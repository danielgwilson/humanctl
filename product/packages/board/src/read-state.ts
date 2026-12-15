// One reducer tracks read status and locally retained answers. A successful read clears earlier errors.
// Ignore responses for older requests or other boards.

export type BoardRead = 'loading' | 'ready' | 'missing' | 'failed' | 'hidden' | 'signedOut';

/** An answer kept on this device after a write that may still save. */
export interface Kept { boardId: string; cardId: string; v: string; code: string }

export interface ReadState {
  /** The board the page is on now. */
  boardId: string;
  /** The newest request started for it; a result with a lower id is late. */
  latest: number;
  read: BoardRead;
  /** By voteKey (board and card). */
  kept: ReadonlyMap<string, Kept>;
}

export type ReadAction =
  | { type: 'board'; boardId: string }
  | { type: 'start'; boardId: string; id: number }
  | { type: 'result'; boardId: string; id: number; read: BoardRead }
  | { type: 'keep'; key: string; entry: Kept }
  | { type: 'unkeep'; key: string };

export const initialRead = (boardId: string): ReadState => ({ boardId, latest: 0, read: 'loading', kept: new Map() });

/** True while a request for this board is the newest one started: only then may its result be applied. */
export const isCurrent = (s: ReadState, boardId: string, id: number): boolean => s.boardId === boardId && id === s.latest;

export function readReducer(s: ReadState, a: ReadAction): ReadState {
  switch (a.type) {
    case 'board':
      // Another board starts from loading; the same board keeps what it shows. Kept answers are by board, so they stay.
      return a.boardId === s.boardId ? s : { ...s, boardId: a.boardId, read: 'loading' };
    case 'start':
      return a.id > s.latest || a.boardId !== s.boardId ? { ...s, boardId: a.boardId, latest: a.id } : s;
    case 'result':
      return isCurrent(s, a.boardId, a.id) ? { ...s, read: a.read } : s;
    case 'keep':
      return { ...s, kept: new Map(s.kept).set(a.key, a.entry) };
    case 'unkeep': {
      if (!s.kept.has(a.key)) return s;
      const kept = new Map(s.kept);
      kept.delete(a.key);
      return { ...s, kept };
    }
  }
}

/**
 * Lets one action through per render. `render()` runs once per render of the component; `take()` is called from
 * handlers and says false for a second call before the next render, which would act on the same card (`answer`).
 */
export function oncePerRender(): { render: () => void; take: () => boolean } {
  let rendered = 1;
  let taken = 0;
  return { render: () => { rendered += 1; }, take: () => { if (taken === rendered) return false; taken = rendered; return true; } };
}
