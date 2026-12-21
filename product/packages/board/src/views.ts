// The board views the page reads from the server (packages/api src/boards.ts and src/votes.ts), and the calls the
// board makes. The shapes are written out here because packages/api's source pulls zod and Node-only code into the
// browser build. The page passes its own calls in (apps/web src/lib/api.ts), so this package holds no fetch.

export interface BoardSummary {
  boardId: string; title: string; summary: string | null; host: string | null; agent: string | null; cards: number; voted: number; createdAt: string; updatedAt: string;
  project: string | null; lastVoteAt: string | null;
  /** An explicit project override. When null, `project` comes from the board’s origin. */
  projectSet?: string | null;
  /** Lowercase tags without the # prefix. Older responses omit this field. */
  tags?: string[];
  /** Archived boards remain searchable but stay out of Taste lists, tabs and counts. */
  archived?: boolean;
  /** The origin repository determines the color of the Taste tile. */
  repo?: string | null;
  /** The originating agent session from `origin.session`, or null on older boards. */
  session?: string | null;
  /** ID of the first board in a group of related rounds or parts. Null for the first board and standalone boards. */
  group?: string | null;
  /** The round the board opens on, how many it has, the open round's unvoted cards, and the cards in later rounds. */
  sitting: number; sittings: number; waiting: number; later: number;
  /** A new board has no answers yet. An updated board has changed since the latest visit or vote. */
  fresh: 'new' | 'updated' | null;
  /** Visible card changes in the latest board update. */
  change: { at: string; added: number; changed: number; removed: number; sections: number } | null;
  openedAt: string | null;
  /** A hidden board, which the page holds only while hidden things show. */
  hidden?: boolean;
  /** The selected cover for the Taste tile, falling back to `meta.cover`. Only returned to the user. */
  cover?: BoardCover | null;
  /** Both picture selections for the Taste tile. Only returned to the user. */
  preview?: BoardPreview;
}
/** The card, its picture path within the board files, and whether the user or the agent selected it. */
export interface BoardCover { cardId: string; file: string; by: 'person' | 'agent' }
/** `loves` prioritizes Love, then Like, then the earliest remaining pictures. `first` takes the first four. Both stop at four. */
export interface BoardPreview { loves: string[]; first: string[] }
/** A pin: a note on one spot of a card's picture; x and y are fractions from its upper left. */
export interface PinView { n: number; x?: number; y?: number; text: string; t: string }
export interface BoardCardView {
  id: string; n: number | null; judge: string; answers: string[]; title: string | null; sitting: number; vote: string | null; note: string | null; pins: PinView[];
  /** When the vote was cast, for the end screen's minutes; null for a vote carried over from another round. */
  votedAt: string | null;
  /** The id of the write that set the vote, when it carried one (vote-outbox.ts tells its own writes by it). */
  writeId?: string | null;
}
export interface BoardView extends BoardSummary {
  /** The round after the open one, when the board has one. */
  next: { sitting: number; cards: number } | null;
  voterId: string | null; cardList: BoardCardView[]; spec: Record<string, unknown>;
  /** Predictions sealed through the API, per predictor (the server's `predictions` table); older reads lack it. */
  predictions?: Array<{ predictor: string; calls: Record<string, { v: string; why?: string }> }>;
}

/** One call's outcome, as the page's api returns it: signedOut when the server did not take this person. */
export type BoardResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string; signedOut: boolean; data?: unknown };

type Props = Record<string, string | number | boolean | null>;

/**
 * How a write goes out. hidden: the write was made on a hidden board while it showed, so it asks with ?hidden=1
 * whatever the switch says when it is sent (a note saves 900 ms after typing, and Hidden may go off before then).
 * keepalive: the request outlives the page (a save on pagehide).
 */
/** hidden: the item is hidden and showing; keepalive: the page is going away; each: a vote cast with the prediction after
 *  each answer on (the server marks it); undo: a rewind's vote, putting back the answer before (the server logs an undo).
 *  key: the write's id, sent as its Idempotency-Key. */
export interface WriteOpts { hidden?: boolean; keepalive?: boolean; each?: boolean; undo?: boolean; key?: string }

/**
 * The device's copy of the last-open board, for drawing it before the read lands. A copy is shown only: it is never
 * sent anywhere, and the read replaces it. `read` returns a copy of this board that the page may draw, or null.
 */
export interface BoardCopy {
  read: (id: string) => BoardView | null;
  /** The board just read from the server. */
  keep: (b: BoardView) => void;
  /** The board is gone, hidden, or the page is signed out. */
  drop: (id: string) => void;
}

/** A rejected comment can be restored only by the reader who wrote it. */
export interface EarlierFeedback { id: string; cardId: string; text: string }
export interface FeedbackReview {
  list: () => readonly EarlierFeedback[];
  subscribe: (notify: () => void) => () => void;
  save: (item: EarlierFeedback) => void;
  forget: (items: readonly EarlierFeedback[]) => void;
}

/** What the board needs from the page: its reads and writes, and the usage events. */
export interface BoardSource {
  copy?: BoardCopy;
  reviewFor: (board: BoardView) => FeedbackReview;
  board: (id: string) => Promise<BoardResult<BoardView>>;
  vote: (board: string, card: string, v: string, opts?: WriteOpts) => Promise<BoardResult<unknown>>;
  /** Writes a card's whole pin list; op and pin say what changed, for the board log. */
  pins: (board: string, card: string, body: { pins: PinView[]; op: 'add' | 'edit' | 'move' | 'remove'; pin: number; previous?: PinView; w?: number; h?: number }, opts?: WriteOpts) => Promise<BoardResult<unknown>>;
  /** Record a visit so the Taste badge can flag later changes. */
  opened: (board: string) => Promise<BoardResult<unknown>>;
  /** Opens a later round; answers with the board open on it. */
  sitting: (board: string, sitting: number, opts?: WriteOpts) => Promise<BoardResult<BoardView>>;
  track: (event: string, props?: Props) => void;
}
