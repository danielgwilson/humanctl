// Track the current card, answers, comments and Rewind history for one visit to a board.
// Send the draft when the user taps Send, answers, skips, changes cards, hides the page or leaves.
// Report failed writes under the card. A queued write keeps the Hidden flag it had when created,
// so turning off Hidden before delivery does not invalidate the write.

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { BoardCardData, BoardDir, BoardTone } from '@humanctl/ui/lib/board-types';

import { agentName, predictorsOf, slipWords } from './end.ts';
import { answersFor, faces, type CardAnswers } from './faces.ts';
import { pinWriter, samePin, type PinOp, type PinWriter } from './pin-writes.ts';
import { storageKey } from './storage.ts';
import { failCode, keepAfter, newWriteId, outboxKey, pageStore, voteOutbox, type OutboxStore, type ServerVote, type VoteOutbox } from './vote-outbox.ts';
import { pinKey, voteKey } from './busy.ts';
import { initialRead, isCurrent, oncePerRender, readReducer, type BoardRead, type ReadAction, type ReadState } from './read-state.ts';
import { voteWriter, type VoteFailure, type VoteWriter } from './vote-writes.ts';
import type { BoardCardView, BoardSource, BoardView, FeedbackReview, PinView } from './views.ts';

/** The longest comment: the server's document cap (BOARD_DOC_MAX, 256 KiB). */
const COMMENT_MAX = 256 * 1024;

/** The vote outbox's store: this browser's localStorage, or this page's memory when storage refuses (vote-outbox.ts). */
const LOCAL: OutboxStore = pageStore(() => window.localStorage);

// A refusal may arrive after the reader has reopened the same board.
const openings = new WeakMap<BoardSource, Set<(boardId: string) => void>>();
const NO_ENTRIES: never[] = [];
const EMPTY: FeedbackReview = {
  list: () => NO_ENTRIES, subscribe: () => () => {}, save: () => {}, forget: () => {},
};

// A device copy and a live read must both draw this board and voter's votes, even while a write is outstanding.
const keyForVote = (b: BoardView, cardId: string): string => voteKey(outboxKey(b.boardId, b.voterId), cardId);
const keptFor = (b: BoardView, state: ReadState) => [...state.kept].flatMap(([key, e]) => key === keyForVote(b, e.cardId) ? [e] : []);

/** Rewind uses the previous answer and swipe direction. A repeated answer (`kept`) or skip needs no undo write. */
interface Step { cardId: string; kind: 'vote' | 'kept' | 'skip'; dir: BoardDir | 'skip'; prev: string | null }
/** The line under the card: words, in an answer's color, or the answers' directions each in its color. */
export interface Line { text: string; tone?: BoardTone; parts?: Array<{ text: string; tone: BoardTone }>; action?: { label: string; onPress: () => void } }


export interface BoardState {
  board: BoardView | null;
  /** The board shown is this device's copy of it; the server's read has not landed (BoardCopy). */
  copied: boolean;
  /** One status for the read of the board: the page renders from it. `failed` with no board held offers a retry. */
  read: BoardRead;
  /** Reads the board again, as the Retry on a failed load does. */
  reload: () => void;
  /** The cards in play: the open round's, or one more pass's. */
  cards: BoardCardView[];
  /** The open round's cards, in board order. */
  round: BoardCardView[];
  /** One more pass in progress: the place in it, for the count ("pass 2 / 9"). */
  pass: { at: number; of: number } | null;
  startPass: (ids: string[]) => void;
  jumpTo: (id: string) => void;
  /** The predictions on this round are shown (on this device). */
  revealed: boolean;
  reveal: () => void;
  /** The prediction after each answer (a setting, off by default; engine prefs.each :2260): its switch, whether this
   *  board has predictions for this voter at all, the agent the switch names (null with two or more: "the
   *  predictions", engine eachBox :2266), and the slip that turns over after an answer while it is on. */
  each: { on: boolean; set: (on: boolean) => void; possible: boolean; agent: string | null };
  slip: Slip | null;
  /** The agents with predictions here, the board's own first; with two or more the end screen picks whose show
   *  (engine setPredictor :1299). `predictor` indexes them. */
  predictors: string[];
  predictor: number;
  setPredictor: (i: number) => void;
  faces: Map<string, BoardCardData>;
  index: number;
  top: BoardCardView | undefined;
  answers: CardAnswers | undefined;
  votes: Map<string, string>;
  /** Each card's newest comment, for the end screen and the grid; a card with none has no entry. */
  notes: Map<string, string>;
  done: number;
  last: Line | undefined;
  /** Set by Rewind: the top card comes in from this side. */
  enter: { from: BoardDir | 'skip'; id: number } | undefined;
  canRewind: boolean;
  /** With no history Rewind just moves to the preceding card. Otherwise it takes this step back. */
  rewindStep: { kind: Step['kind']; label: string } | undefined;
  answer: (dir: BoardDir) => void;
  skip: () => void;
  previous: () => void;
  rewind: () => void;
  /** Unsent comment on the top card. Send, answer, skip and card changes all submit the draft. */
  draft: string;
  setDraft: (text: string) => void;
  /** Sends the draft as a top-level comment on the card it was typed on. */
  sendDraft: (explicit?: boolean) => void;
  /** Restoring rejected text never posts it without an explicit Send. */
  earlier: { text: string; restore: () => void } | null;
  startRound: (sitting: number) => Promise<boolean>;
  /** Each card's pins. */
  pins: Map<string, PinView[]>;
  /** The number a new pin on this card takes: the highest there plus one. */
  nextPin: (cardId: string) => number;
  /** Adds a pin with its note; an empty note keeps nothing. */
  /** x and y both given: a pin on the picture; both left out: a top-level comment on the card. */
  pinAdd: (cardId: string, x: number | undefined, y: number | undefined, text: string, size?: { w: number; h: number }) => void;
  /** Saves a pin's note; an empty note removes the pin. */
  pinEdit: (cardId: string, before: PinView, text: string) => void;
  pinMove: (cardId: string, before: PinView, x: number, y: number, size?: { w: number; h: number }) => void;
  pinRemove: (cardId: string, before: PinView) => void;
  /** A vote or comment write is on its way, or a comment waits in the bar to be sent. */
  writing: () => boolean;
  /** A vote on any card, from the grid (engine castVote :2700): the same answer again changes nothing. */
  voteOn: (cardId: string, v: string) => void;
  /** Answers kept on this device after a failed write that may still save, by card, with the failure's code. */
  unsaved: Map<string, { v: string; code: string }>;
  /** Retry the votes retained on this device. */
  retrySaving: () => void;
  /** Z on the grid (engine undoLast :1789-1799): the last grid vote of this opening goes back to the answer it
   *  replaced, written as an undo. False when there is none. */
  undoGrid: () => boolean;
}

/** What the agent predicted on the card just answered: its answer word and tone, how it compares, and its reason
 *  (engine dSlip :3677-3694). `id` changes with each slip, so the same words turn over again. */
export interface Slip {
  id: number; agent: string; label: string; tone: BoardTone | undefined; word: string; why?: string;
  /** Two or more agents predicted: a line each after the first, and no reason (engine dSlip :3683-3691). */
  more?: Array<{ agent: string; label: string; tone: BoardTone | undefined; word: string }>;
}

/** Insert a card opened from another round in the grid, preserving board order. */
export const roundWith = (b: Pick<BoardView, 'cardList'>, round: BoardCardView[], id: string | null): BoardCardView[] => {
  if (!id || round.some((c) => c.id === id)) return round;
  const card = b.cardList.find((c) => c.id === id);
  if (!card) return round;
  const at = (c: BoardCardView): number => b.cardList.indexOf(c);
  return [...round, card].sort((x, y) => at(x) - at(y));
};

/** Select the stint’s cards in board order, falling back to the open round if none match. */
export const roundOf = (b: BoardView, only?: readonly string[] | null): BoardCardView[] => {
  if (only?.length) {
    const want = new Set(only);
    const cut = b.cardList.filter((c) => want.has(c.id));
    if (cut.length) return cut;
  }
  return b.cardList.filter((c) => c.sitting === b.sitting);
};

/** source: the page's calls, one object for the page's life. `only`: a stint's cards (the run across boards). */
export function useBoard(boardId: string, tick: number, source: BoardSource, only: readonly string[] | null = null, signedOut = false): BoardState {
  const onlyKey = only?.join(',') ?? '';
  const onlyRef = useRef(only);
  onlyRef.current = only;
  const { track } = source;
  // The device's copy of this board, drawn before the read lands (BoardCopy). `fromCopy`: what shows is that copy, no
  // read has replaced it; `copyAt` is the card it opened on.
  const [boot] = useState(() => source.copy?.read(boardId) ?? null);
  const fromCopy = useRef(boot !== null);
  const [copied, setCopied] = useState(boot !== null);
  const copyAt = useRef<number | null>(null);
  const copyFailed = useRef(false);
  const [loaded, setBoard] = useState<BoardView | null>(boot);
  // The route changes before the effect that loads its copy. Never give the last board the new one's handlers.
  const board = loaded?.boardId === boardId ? loaded : null;
  const review = board && !signedOut ? source.reviewFor(board) : EMPTY;
  const notices = useSyncExternalStore(review.subscribe, review.list);
  // The read status and the kept answers, one state. `rs` is the latest state at once (each action is applied to it
  // as it is sent), for event handlers and for a read that lands after an await; the render reads `readState`.
  const [readState, dispatchRead] = useReducer(readReducer, boardId, initialRead);
  const rs = useRef(readState);
  const send = (a: ReadAction): void => { rs.current = readReducer(rs.current, a); dispatchRead(a); };
  const sendNow = useRef(send);
  sendNow.current = send;
  const reqSeq = useRef(0);
  const firstIndex = (b: BoardView, drawn?: ReadonlyMap<string, string>): number => {
    const round = roundOf(b, only);
    const first = round.findIndex((c) => !(drawn?.get(c.id) ?? c.vote));
    return first < 0 ? round.length : first;
  };
  const [index, setIndex] = useState<number | null>(() => (boot ? firstIndex(boot) : null));
  const [extra, setExtra] = useState<string | null>(null);
  const [votes, setVotes] = useState<Map<string, string>>(() => new Map(boot?.cardList.map((c) => [c.id, c.vote ?? '']) ?? []));
  const [pins, setPins] = useState<Map<string, PinView[]>>(() => new Map(boot?.cardList.map((c) => [c.id, c.pins ?? []]) ?? []));
  const [steps, setSteps] = useState<Step[]>([]);
  // The grid's votes in this opening, newest last, each with the answer it replaced: Z takes them back in turn. A ref,
  // so a held Z's repeats, which can come before the next draw, each take the next one.
  const gridUndo = useRef<Array<{ cardId: string; prev: string }>>([]);
  const [last, setLast] = useState<Line | undefined>(undefined);
  // The card Rewind brought back, and the side it comes in from.
  const [enter, setEnter] = useState<{ from: BoardDir | 'skip'; id: number } | undefined>(undefined);
  // A read must preserve the unsent draft. Bind `send` to the original board and writer so switching
  // boards before submission still sends the comment to the correct card (test/board-move.e2e.test.ts).
  type Words = { opening: PinWriter; cardId: string; text: string; review: FeedbackReview };
  const hold = ({ review, cardId, text }: Words): void => {
    if (text.trim()) review.save({ id: newWriteId(), cardId, text });
  };
  type Draft = Words & { manual: boolean; send: (keepalive: boolean) => void };
  const [draftOf, setDraftOf] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const commitDraft = useRef<(keepalive?: boolean, explicit?: boolean) => void>(() => {});
  // Vote writes, one card at a time and in order (vote-writes.ts).
  const votesOut = useRef<VoteWriter | null>(null);
  votesOut.current ??= voteWriter();
  // Answers the server has not taken yet, kept on this device per board and voter and sent again on the next load
  // (vote-outbox.ts). Reached through refs, so the read handler made once sees the latest.
  const outbox = useRef<{ key: string; o: VoteOutbox } | null>(null);
  const outboxOf = (b: { boardId: string; voterId: string | null }): VoteOutbox => {
    const key = outboxKey(b.boardId, b.voterId);
    if (outbox.current?.key !== key) outbox.current = { key, o: voteOutbox(LOCAL, key) };
    return outbox.current.o;
  };
  const resent = useRef(new Set<string>());
  // Retry reads the board and reconciles the outbox just as on initial load. Install it once `read` exists.
  const retryNow = useRef<() => void>(() => undefined);
  const notSaved = (text: string, r: { status: number; signedOut: boolean }): Line => ({ text, ...(keepAfter(r) ? { action: { label: 'Retry', onPress: () => retryNow.current() } } : {}) });
  // Keep a retryable vote visible on the board and in All cards across reads. Include the board in the key
  // because card IDs can repeat. The failure code appears in the All cards banner. Clear the retained vote
  // when a later write succeeds or is refused. A refusal restores the server’s answer.
  const keep = (b: BoardView, cardId: string, v: string, r: VoteFailure): void => {
    send({ type: 'keep', key: keyForVote(b, cardId), entry: { boardId: b.boardId, cardId, v, code: failCode(r) } });
  };
  const unkeep = (b: BoardView, cardId: string): void => {
    const key = keyForVote(b, cardId);
    votesOut.current?.clear(key);
    send({ type: 'unkeep', key });
  };
  const drawnVotes = (b: BoardView): Map<string, string> => new Map(b.cardList.map((c) => {
    const key = keyForVote(b, c.id);
    return [c.id, votesOut.current!.pending(key) ?? rs.current.kept.get(key)?.v ?? c.vote ?? ''];
  }));
  // Always settle the original outbox. A refusal must not change the answer or undo history on another board.
  const failedVote = (b: BoardView, { cardId, v, id }: { cardId: string; v: string; id: string }, box: VoteOutbox, label: string, onRefused?: () => void) =>
    (r: VoteFailure, back: string): void => {
      const here = mounted.current && writer.current?.boardId === b.boardId && writer.current.voterId === b.voterId;
      if (keepAfter(r)) keep(b, cardId, v, r);
      else {
        box.dropped(cardId, id);
        unkeep(b, cardId);
        if (here) {
          setVotes((m) => new Map(m).set(cardId, back));
          onRefused?.();
        }
      }
      if (here) setLast(notSaved(r.signedOut ? 'Not saved: sign-in needed' : `${label}: ${r.error}`, r));
    };
  const sourceNow = useRef(source);
  sourceNow.current = source;
  // What the server holds for each card as far as the page knows (by voteKey): from a read for a card with no write
  // on its way, and from each write it takes. A new run of writes on a card starts from it.
  const held = useRef(new Map<string, ServerVote>());
  const serverOf = (c: BoardCardView): ServerVote => ({ id: c.writeId ?? null, v: c.vote ?? '', at: c.votedAt });
  /** Retry unsent answers on the first read of each board and on later reads while local answers remain pending. */
  const resendUnsent = (b: BoardView): void => {
    resent.current.add(b.boardId);
    const box = outboxOf(b);
    const again = box.resend(new Map(b.cardList.map((c) => [c.id, serverOf(c)])));
    // An entry leaves the outbox after delivery or a vote from another device. Show the server’s answer in either case.
    const going = new Set(again.map((u) => u.cardId));
    for (const e of keptFor(b, rs.current)) if (!going.has(e.cardId)) unkeep(b, e.cardId);
    for (const u of again) {
      const now = b.cardList.find((c) => c.id === u.cardId)?.vote ?? '';
      // Under its own write id: if it did land after all, the server takes it once.
      const opts = { hidden: b.hidden === true, keepalive: true, key: u.id, ...(u.each ? { each: true } : {}), ...(u.undo ? { undo: true } : {}) };
      const k = keyForVote(b, u.cardId);
      // A write of it already on its way: that one decides.
      if (votesOut.current!.holds(k)) continue;
      void votesOut.current!.write(k, u.v, now, async () => {
        const r = await sourceNow.current.vote(b.boardId, u.cardId, u.v, opts);
        if (r.ok) { box.acked(u.cardId, u.id); held.current.set(k, { id: u.id, v: u.v, at: null }); unkeep(b, u.cardId); }
        return r;
      }, failedVote(b, u, box, 'Not saved'));
    }
  };
  // A writer belongs to one opening. Its write still goes to the original board on departure, but its
  // callbacks must never draw over a later board, even on A -> B -> A or when two voters share a card id.
  const pinDeps = useRef<{ reread: () => void; setLast: (l: Line) => void }>({ reread: () => undefined, setLast: () => undefined });
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const writer = useRef<{ boardId: string; voterId: string | null | undefined; w: PinWriter; busy: Set<string>; refused?: 'signedOut' | 'missing' | 'hidden' } | null>(null);
  const writerFor = (id: string, view: BoardView | null) => {
    const voterId = view?.boardId === id ? view.voterId : undefined;
    if (writer.current?.boardId === id && (writer.current.voterId === voterId || (voterId === undefined && writer.current.refused))) return writer.current;
    const busy = new Set<string>();
    const current = (): boolean => mounted.current && writer.current?.w === w;
    const w: PinWriter = pinWriter({
      boardId: id, voterId,
      send: (cardId, body, hidden, keepalive) => source.pins(id, cardId, body, { hidden, ...(keepalive ? { keepalive: true } : {}) }),
      show: (cardId, list) => { if (current()) setPins((m) => new Map(m).set(cardId, list)); },
      failed: (pin, error, signedOut, uncertain) => {
        if (current()) pinDeps.current.setLast({ text: signedOut ? 'Sign in to check your comment.' : uncertain ? 'Save unconfirmed. Check the comments.' : `Comment ${pin} not saved. ${error}` });
      },
      reread: () => { if (current()) pinDeps.current.reread(); },
      busy,
    });
    // A copy can be on screen before the first live read. A refused edit still has to put its thread back.
    if (view?.boardId === id) for (const c of view.cardList) w.seed(c.id, c.pins ?? []);
    writer.current = { boardId: id, voterId, w, busy };
    return writer.current;
  };
  const pinsOut = writerFor(boardId, board);
  // The app can lose its sign-in on a list read while this board still holds a good response.
  const signedOutNow = useRef(signedOut);
  signedOutNow.current = signedOut;
  if (signedOut) pinsOut.refused = 'signedOut';
  useEffect(() => { if (signedOut) setBoard(null); }, [signedOut]);

  // What the server held for each card of a copy, as far as the page knows: a write made before the read lands starts
  // from it (the read sets it again).
  const seed = (c: BoardView): void => { for (const x of c.cardList) held.current.set(keyForVote(c, x.id), serverOf(x)); };
  // The round the last read opened on, to see it change.
  const sittingSeen = useRef<number | null>(null);
  const apply = useCallback((b: BoardView): void => {
    // If the user is still on the initial card of the cached copy, switch to the first card from the live read.
    const wasCopy = fromCopy.current;
    fromCopy.current = false;
    setCopied(false);
    if (writer.current?.boardId === b.boardId && writer.current.voterId !== undefined && writer.current.voterId !== b.voterId) {
      draftRef.current = null;
      setDraftOf(null);
      setSteps([]);
      gridUndo.current = [];
      setLast(undefined);
    }
    const incoming = writerFor(b.boardId, b);
    for (const c of b.cardList) if (!votesOut.current!.holds(keyForVote(b, c.id))) held.current.set(keyForVote(b, c.id), serverOf(c));
    if (!resent.current.has(b.boardId) || keptFor(b, rs.current).length) resendUnsent(b);
    const drawn = drawnVotes(b);
    setBoard(b);
    setVotes(drawn);
    setPins((m) => new Map(b.cardList.map((c) => [c.id, incoming.busy.has(pinKey(b.boardId, c.id)) ? (m.get(c.id) ?? []) : (c.pins ?? [])])));
    // A read is the server's word for every card with no pin write on its way.
    for (const c of b.cardList) incoming.w.seed(c.id, c.pins ?? []);
    // Open on the first unanswered card of the active round. Repeat when another device advances the round.
    const moved = sittingSeen.current !== null && sittingSeen.current !== b.sitting;
    sittingSeen.current = b.sitting;
    if (moved) { setSteps([]); setLast(undefined); setPassIds(null); setExtra(null); }
    setIndex((i) => {
      if (i !== null && !moved && !(wasCopy && i === copyAt.current)) return i;
      const round = roundOf(b, onlyRef.current);
      const first = round.findIndex((c) => !drawn.get(c.id));
      return first < 0 ? round.length : first;
    });
  }, []);

  // Report a visit once the board loads, once per opening.
  const openedSaid = useRef('');
  const read = useCallback(async (): Promise<void> => {
    if (signedOutNow.current) return;
    // Every read has an id. A result is dropped when a newer read started or the page is on another board by then.
    const id = ++reqSeq.current;
    sendNow.current({ type: 'start', boardId, id });
    const r = await source.board(boardId);
    if (!mounted.current || signedOutNow.current || !isCurrent(rs.current, boardId, id)) return;
    const result = (next: BoardRead): void => sendNow.current({ type: 'result', boardId, id, read: next });
    if (r.ok && openedSaid.current !== boardId) {
      openedSaid.current = boardId;
      void source.opened(boardId);
    }
    if (!r.ok) {
      const hiddenBoard = r.status === 403 && Boolean(r.data) && typeof r.data === 'object' && 'hidden' in (r.data as object);
      const gone = r.signedOut || r.status === 404 || hiddenBoard;
      if (gone) {
        // Nothing of a board the server refuses stays drawn from the copy, or on the device.
        source.copy?.drop(boardId);
        // A temporary sign-out or missing board can recover in this opening. Suspend the field and
        // its sends until a fresh read confirms the same board and voter. Hidden keeps its lock behavior.
        if ((r.signedOut || r.status === 404) && writer.current?.boardId === boardId) {
          writer.current.refused = r.signedOut ? 'signedOut' : 'missing';
          setBoard(null);
        }
        if (fromCopy.current) {
          fromCopy.current = false;
          setCopied(false);
          setBoard(null);
          // Resetting a suspended field's index would look like a card change on recovery and send the draft.
          if (!writer.current?.refused || !draftRef.current) setIndex(null);
        }
      }
      if (r.signedOut) result('signedOut');
      else if (r.status === 404) result('missing');
      else if (hiddenBoard) result('hidden');
      else {
        result('failed');
        if (fromCopy.current) {
          // The read failed and the copy stays: say so, with a way to ask again.
          copyFailed.current = true;
          setLast({ text: 'Can not reach humanctl, showing the copy this device saved', action: { label: 'Retry', onPress: () => retryNow.current() } });
        }
      }
      return;
    }
    // A good read clears whatever the last one said: missing, signed out, failed, hidden.
    result('ready');
    if (writer.current?.boardId === boardId && writer.current.voterId === r.data.voterId) delete writer.current.refused;
    if (copyFailed.current) { copyFailed.current = false; setLast(undefined); }
    apply(r.data);
    source.copy?.keep(r.data);
  }, [boardId, source, apply]);
  useLayoutEffect(() => {
    const active = openings.get(source) ?? new Set<(boardId: string) => void>();
    const refuse = (id: string) => {
      if (id !== boardId) return;
      if (writer.current?.boardId === boardId) writer.current.refused = 'hidden';
      // Invalidate an already-fetched pre-Hide read before the next
      // render, even while other writes are still pending.
      void read();
    };
    active.add(refuse);
    openings.set(source, active);
    return () => { active.delete(refuse); };
  }, [boardId, source, read]);
  retryNow.current = (): void => {
    resent.current.delete(boardId);
    setLast(undefined);
    void read();
  };

  // A new stint on the same board (Continue from a handoff) opens on its own first card with no answer.
  const onlySeen = useRef(onlyKey);
  useEffect(() => {
    if (onlySeen.current === onlyKey) return;
    onlySeen.current = onlyKey;
    setSteps([]);
    setLast(undefined);
    setPassIds(null);
    setIndex(null);
    if (board) apply(board);
  }, [onlyKey]);
  const bootId = useRef(boot ? boardId : null);
  useEffect(() => {
    sittingSeen.current = null;
    setSteps([]);
    gridUndo.current = [];
    setLast(undefined);
    send({ type: 'board', boardId });
    copyFailed.current = false;
    // The opening's own board is already drawn from its copy; another board draws its copy, if it has one.
    if (bootId.current === boardId) { bootId.current = null; copyAt.current = index; seed(boot!); return; }
    const c = source.copy?.read(boardId) ?? null;
    fromCopy.current = c !== null;
    setCopied(c !== null);
    setBoard(c);
    const drawn = c ? drawnVotes(c) : undefined;
    copyAt.current = c ? firstIndex(c, drawn) : null;
    setIndex(copyAt.current);
    if (c && drawn) {
      setVotes(drawn);
      setPins(new Map(c.cardList.map((x) => [x.id, x.pins ?? []])));
      seed(c);
    }
  }, [boardId]);
  useEffect(() => { void read(); }, [read, tick]);

  // The board holds the open round (engine inSitting :1347, dBoardList :2932), and a card of another round the grid
  // opened with all rounds shown (`extra`).
  useEffect(() => { setExtra(null); }, [boardId]);
  const round = useMemo(() => (board ? roundWith(board, roundOf(board, onlyRef.current), extra) : []), [board, onlyKey, extra]);
  // One more pass (engine dStartPass :3667-3672): only the round's cards with no answer and its middle answers with
  // no note, in card order. The round's own list comes back at the pass's end.
  const [passIds, setPassIds] = useState<string[] | null>(null);
  const cards = useMemo(() => (passIds ? passIds.map((id) => round.find((c) => c.id === id)).filter((c): c is BoardCardView => Boolean(c)) : round), [round, passIds]);
  const at = index ?? 0;
  const top = cards[at];
  const faceMap = useMemo(() => (board ? faces(board) : new Map<string, BoardCardData>()), [board]);
  const answers = top && board ? answersFor(board.spec, top) : undefined;
  // The board is hidden and shows: each write made now asks with ?hidden=1 when it goes out (WriteOpts, views.ts).
  const shownHidden = board?.hidden === true;

  // A card change, leaving the board, or hiding the page sends what is in the bar. A phone that switches app hides
  // the page without a pagehide.
  useEffect(() => () => commitDraft.current(), [at, boardId]);
  useEffect(() => {
    const onHide = (): void => commitDraft.current(true);
    const onVisibility = (): void => { if (document.hidden) commitDraft.current(true); };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // The prediction after each answer, kept on this device per board as the engine keeps it in its prefs (:2261).
  const eachKey = `humanctl:each:${boardId}`;
  const [eachSet, setEachSet] = useState(false);
  useEffect(() => {
    try { setEachSet(window.localStorage.getItem(eachKey) === '1'); } catch { setEachSet(false); }
  }, [eachKey]);
  const setEach = (on: boolean): void => {
    setEachSet(on);
    try { if (on) window.localStorage.setItem(eachKey, '1'); else window.localStorage.removeItem(eachKey); } catch { /* storage off: on for this opening */ }
    track('deck_each', { on });
  };
  // Every agent's predictions for this voter: the board JSON's and any sealed through the API (predictorsOf).
  const preds = useMemo(() => (board ? predictorsOf(board) : []), [board]);
  const eachOn = eachSet && preds.length > 0;
  const [slip, setSlip] = useState<Slip | null>(null);
  const slipT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(slipT.current), []);
  /** The slip for an answer: shown 1.8 s, then it turns back (engine D.slipT :3693). */
  const showSlip = (card: BoardCardView, v: string): void => {
    if (!eachOn || !board) return;
    const lines = (preds.length > 1 ? preds : preds.slice(0, 1)).flatMap((p) => {
      const call = p.calls.get(card.id);
      return call ? [{ agent: p.name, ...slipWords(board.spec, card.judge, v, call) }] : [];
    });
    const [first, ...rest] = lines;
    if (!first) return;
    setSlip(rest.length
      ? { id: Date.now(), agent: first.agent, label: first.label, tone: first.tone, word: first.word, more: rest.map(({ agent, label, tone, word }) => ({ agent, label, tone, word })) }
      : { id: Date.now(), ...first });
    clearTimeout(slipT.current);
    slipT.current = setTimeout(() => setSlip(null), 1800);
  };

  /** `each`: an answer given with the prediction after each answer on (engine castVote :1780-1785). A rewind's write
   *  never carries it (engine undoLast :1795). */
  const write = (card: BoardCardView, v: string, prev: string, label: Line, each = false, undo = false, onRefused?: () => void): void => {
    if (!board) return;
    setVotes((m) => new Map(m).set(card.id, v));
    setLast(label);
    // keepalive: a write on its way when the tab or the app closes still reaches the server.
    const opts = { hidden: shownHidden, keepalive: true, ...(each && v ? { each: true } : {}), ...(undo ? { undo: true } : {}) };
    const k = keyForVote(board, card.id);
    // Each write has its own id, sent as its Idempotency-Key and kept with the vote, so a later load tells this
    // device's writes from another's (vote-outbox.ts).
    const wid = newWriteId();
    const box = outboxOf(board);
    box.queued(card.id, v, wid, held.current.get(k) ?? { id: null, v: prev, at: null }, { each: Boolean(each && v), undo });
    void votesOut.current!.write(k, v, prev, async () => {
      const r = await source.vote(board.boardId, card.id, v, { ...opts, key: wid });
      if (r.ok) { box.acked(card.id, wid); held.current.set(k, { id: wid, v, at: null }); unkeep(board, card.id); }
      return r;
    }, failedVote(board, { cardId: card.id, v, id: wid }, box, `#${card.n ?? ''} not saved`, () => {
      if (writer.current === pinsOut) onRefused?.();
    }));
  };

  // The render an answer was given in: a second answer before the next render sees the same top card and writes
  // nothing. It lapses on any render, so it cannot stay set.
  const answerGate = useRef<ReturnType<typeof oncePerRender> | null>(null);
  answerGate.current ??= oncePerRender();
  answerGate.current.render();
  const answer = (dir: BoardDir): void => {
    if (!top || !answers) return;
    const v = answers.valueOf(dir);
    if (!v) return;
    if (!answerGate.current!.take()) return;
    commitDraft.current();
    const prev = votes.get(top.id) ?? '';
    const label: Line = { text: `#${top.n ?? at + 1} · ${answers.labelOf(v)}`, ...(answers.toneOf(v) ? { tone: answers.toneOf(v)! } : {}) };
    // Repeating an answer advances the card and shows the usual feedback without writing a new vote.
    // Rewind brings it back without an undo write.
    if (v === prev) setLast(label);
    else write(top, v, prev, label, eachOn);
    showSlip(top, v);
    setSteps((s) => [...s, { cardId: top.id, kind: v === prev ? 'kept' : 'vote', dir, prev: prev || null }]);
    setIndex(at + 1);
  };

  const voteOn = (cardId: string, v: string): void => {
    const card = board?.cardList.find((c) => c.id === cardId);
    if (!card || !board) return;
    const prev = votes.get(cardId) ?? '';
    if (prev === v) return;
    const a = answersFor(board.spec, card);
    write(card, v, prev, { text: `#${card.n ?? ''} · ${a.labelOf(v)}`, ...(a.toneOf(v) ? { tone: a.toneOf(v)! } : {}) }, eachOn);
    gridUndo.current.push({ cardId, prev });
  };

  const undoGrid = (): boolean => {
    // A card gone from the board since is passed over, as undoLast does (:1793).
    for (let u = gridUndo.current.pop(); u; u = gridUndo.current.pop()) {
      const card = board?.cardList.find((c) => c.id === u.cardId);
      if (!card || !board) continue;
      write(card, u.prev, votes.get(card.id) ?? '', { text: `Undid #${card.n ?? ''}` }, false, true);
      return true;
    }
    return false;
  };

  const skip = (): void => {
    if (!top) return;
    commitDraft.current();
    const held = votes.get(top.id);
    setSteps((s) => [...s, { cardId: top.id, kind: 'skip', dir: 'skip', prev: held || null }]);
    setLast({ text: `#${top.n ?? at + 1} · skipped, ${held && answers ? `still ${answers.labelOf(held)}` : 'comes back on rewind'}` });
    setIndex(at + 1);
  };

  const showPrevious = (i: number, now: string, from: BoardDir | 'skip'): void => {
    const card = cards[i];
    if (!card) return;
    setIndex(i);
    const label = now && board ? answersFor(board.spec, card).labelOf(now) : '';
    setLast({ text: `Back to #${card.n ?? i + 1}${label ? ` · ${label}` : ''}` });
    setEnter({ from, id: Date.now() });
  };

  // A left gesture on a saved answer browses the current pass. Results may have moved the top card
  // far from the last vote. Leave that vote, and the step that can undo it, alone.
  const previous = (): void => {
    const card = cards[at - 1];
    if (card) showPrevious(at - 1, votes.get(card.id) ?? '', 'left');
  };
  const step = steps[steps.length - 1];
  const backAt = useMemo(() => step ? cards.findIndex(c => c.id === step.cardId) : Math.min(at, cards.length) - 1, [step, cards, at]);
  const backCard = cards[backAt];
  const rewindStep = step ? {
    kind: step.kind,
    label: backCard ? `${step.kind === 'vote' ? 'Undo' : 'Back to'} #${backCard.n ?? backAt + 1}` : 'Rewind',
  } : undefined;

  /** Back one step (engine dRewind :3446-3462): a vote is undone, and the card comes back from the side it left,
   *  wearing the answer it holds now, with "Back to #11 · Like" on the line. With no step in this opening it goes
   *  back one card. */
  const rewind = (): void => {
    if (step) setSteps((s) => s.slice(0, -1));
    if (!backCard) return;
    const held = votes.get(backCard.id) ?? '';
    if (step?.kind === 'vote') {
      const stepAt = steps.length - 1;
      // An undo, as today's undoLast: the server logs it as one, also when it puts back an earlier answer.
      // A refused undo puts the step back, so the next Z tries it again; a write that may still save keeps it popped.
      write(backCard, step.prev ?? '', held, { text: '' }, false, true, () => setSteps((s) => { const i = Math.min(stepAt, s.length); return [...s.slice(0, i), step, ...s.slice(i)]; }));
    }
    showPrevious(backAt, step?.kind === 'vote' ? (step.prev ?? '') : held, step?.dir ?? 'left');
  };

  const setDraft = (text: string, restored = false): void => {
    if (!top) return;
    if (draftRef.current && draftRef.current.cardId !== top.id) commitDraft.current();
    const cardId = top.id;
    const manual = restored || Boolean(draftRef.current?.manual);
    // Only the opening that sent the words may put them back in an empty bar.
    const make = (manualOnly = manual): Draft => ({
      opening: pinsOut.w, cardId, text, manual: manualOnly, review,
      send: (keepalive) => pinAdd(cardId, undefined, undefined, text, undefined, { keepalive, onFail: () => {
        if (draftRef.current || !mounted.current || writer.current !== pinsOut || pinsOut.refused) return false;
        // A save without a receipt must not replay on a vote or departure.
        draftRef.current = make(true);
        setDraftOf(draftRef.current);
        return true;
      } }),
    });
    draftRef.current = text ? make() : null;
    setDraftOf(draftRef.current);
  };

  // Submit one change at a time and confirm only the matching server reply.
  const cardOf = (id: string): BoardCardView | undefined => board?.cardList.find((c) => c.id === id);
  pinDeps.current = { reread: () => { void read(); }, setLast };
  const listOf = (cardId: string): PinView[] => pinsOut.w.now(cardId) ?? pins.get(cardId) ?? [];
  type DraftWrite = { keepalive?: boolean; onFail?: () => boolean };
  const pinWrite = (cardId: string, list: PinView[], op: PinOp, pin: number, line: string, size?: { w: number; h: number }, out?: DraftWrite): void => {
    // The page can already have a new writer when the old draft's departure handler runs.
    if (pinsOut.refused) return;
    const pending = { text: op === 'remove' ? 'Removing comment…' : op === 'move' ? 'Moving pin…' : 'Saving comment…' };
    if (mounted.current && writer.current === pinsOut) setLast(pending);
    void pinsOut.w.write(cardId, list, op, pin, { size, hidden: shownHidden, ...(out?.keepalive ? { keepalive: true } : {}),
      saved: () => {
        if (mounted.current && writer.current === pinsOut) setLast(current => current === pending ? { text: line } : current);
      },
      onFail: (status, signedOut, hiddenBoard) => {
        if (signedOut || status === 401 || (status === 403 && !hiddenBoard) || signedOutNow.current) return;
        if (hiddenBoard) {
          // Stop persistence before keeping the words. A later authorized
          // read by this voter can recover them from this tab's memory.
          source.copy?.drop(boardId);
          for (const refuse of openings.get(source) ?? []) refuse(boardId);
        }
        if (!hiddenBoard && status !== 404 && status !== 409 && status !== 412 && out?.onFail?.()) return;
        const text = list.find(p => p.n === pin)?.text;
        if (text && (op === 'add' || op === 'edit')) hold({ cardId, text, opening: pinsOut.w, review });
      },
    });
  };
  const nextPin = (cardId: string): number => listOf(cardId).reduce((m, p) => Math.max(m, p.n), 0) + 1;
  const clip = (text: string): string => text.trim().slice(0, COMMENT_MAX);
  const round4 = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
  const pinAdd = (cardId: string, x: number | undefined, y: number | undefined, text: string, size?: { w: number; h: number }, out?: DraftWrite): void => {
    const t = clip(text);
    const card = cardOf(cardId);
    if (!t || !card) return;
    const n = nextPin(cardId);
    const at = x !== undefined && y !== undefined ? { x: round4(x), y: round4(y) } : {};
    const p = { n, ...at, text: t, t: new Date().toISOString() };
    pinWrite(cardId, [...listOf(cardId), p], 'add', n, `${'x' in at ? 'Pin' : 'Comment'} ${n} saved on #${card.n ?? ''}.`, size, out);
  };
  // The bar's words go to the card they were typed on as a top-level comment: on a send, an answer, a skip, a card change.
  commitDraft.current = (keepalive = false, explicit = false): void => {
    const d = draftRef.current;
    // Suspend only in the opening that owns this draft. Leaving it while signed out
    // must retire the words, even when the destination is also suspended.
    if (!d || (writer.current?.w === d.opening && writer.current.refused)) return;
    draftRef.current = null;
    setDraftOf(null);
    if (d.manual && !explicit) {
      if (!signedOutNow.current) hold(d);
      return;
    }
    if (!signedOutNow.current) d.send(keepalive);
  };
  // The viewer can refresh while an editor is open. Compare the pin
  // from that editor with the one the writer would change right now.
  const currentPin = (cardId: string, before: PinView, unsent?: string): boolean => {
    const p = listOf(cardId).find(p => p.n === before.n);
    if (samePin(before, p)) return true;
    if (unsent) hold({ cardId, text: unsent, opening: pinsOut.w, review });
    if (mounted.current && writer.current === pinsOut) setLast({ text: 'Comment changed. Check the latest comments.' });
    return false;
  };
  const pinRemove = (cardId: string, before: PinView): void => {
    const { n } = before;
    const list = listOf(cardId);
    const card = cardOf(cardId);
    if (!card || !currentPin(cardId, before)) return;
    pinWrite(cardId, list.filter((p) => p.n !== n), 'remove', n, `${before.x !== undefined ? 'Pin' : 'Comment'} ${n} removed from #${card.n ?? ''}.`);
  };
  const pinEdit = (cardId: string, before: PinView, text: string): void => {
    const { n } = before;
    const t = clip(text);
    const list = listOf(cardId);
    if (!t) { pinRemove(cardId, before); return; }
    if (!currentPin(cardId, before, t) || t === before.text) return;
    pinWrite(cardId, list.map((p) => (p.n === n ? { ...p, text: t, t: new Date().toISOString() } : p)), 'edit', n, `${before.x !== undefined ? 'Pin' : 'Comment'} ${n} saved on #${cardOf(cardId)?.n ?? ''}.`);
  };
  const pinMove = (cardId: string, before: PinView, x: number, y: number, size?: { w: number; h: number }): void => {
    const { n } = before;
    const list = listOf(cardId);
    if (!currentPin(cardId, before)) return;
    pinWrite(cardId, list.map((p) => (p.n === n ? { ...p, x: round4(x), y: round4(y), t: new Date().toISOString() } : p)), 'move', n, `Pin ${n} moved.`, size);
  };

  /** Opens the next round (today lib/hub-taste-host.ts:363-374); false when the server did not take it. */
  const startRound = async (sitting: number): Promise<boolean> => {
    const r = await source.sitting(boardId, sitting, { hidden: shownHidden });
    if (!r.ok || !mounted.current || writer.current !== pinsOut || pinsOut.refused) return false;
    setIndex(null);
    setSteps([]);
    setLast(undefined);
    apply(r.data);
    return true;
  };

  /** Puts a card of the round on top, from Results (engine dJump :3764): a pass in progress ends. */
  const jumpTo = (id: string): void => {
    if (!board) return;
    // A card of the open round opens in the round; one of another round (a grid tile with all rounds shown) is taken
    // in at its place, where today's board opens it.
    const base = roundOf(board, onlyRef.current);
    const own = base.some((c) => c.id === id);
    const i = (own ? base : roundWith(board, base, id)).findIndex((c) => c.id === id);
    if (i < 0) return;
    setExtra(own ? null : id);
    setPassIds(null);
    setIndex(i);
    setLast(undefined);
  };
  const startPass = (ids: string[]): void => {
    if (!ids.length) return;
    setPassIds(ids);
    setIndex(0);
    setSteps([]);
    setLast(undefined);
  };
  // The pass ends when its last card is answered or skipped: the end screen speaks for the whole round again.
  const passOver = Boolean(passIds) && at >= cards.length;
  useEffect(() => {
    if (!passOver) return;
    setPassIds(null);
    setIndex(round.length);
  }, [passOver]);

  // Keep predictions sealed until the user reveals them. Save that choice per device, board, voter and round.
  const revealAt = board ? storageKey(`humanctl:revealed:${board.boardId}:${board.voterId ?? ''}:${board.sitting}`) : '';
  const [revealed, setRevealedState] = useState(false);
  useEffect(() => {
    try { setRevealedState(Boolean(revealAt && window.localStorage.getItem(revealAt))); } catch { setRevealedState(false); }
  }, [revealAt]);
  const reveal = (): void => {
    setRevealedState(true);
    try { if (revealAt) window.localStorage.setItem(revealAt, new Date().toISOString()); } catch { /* storage off: shown for this opening */ }
  };

  const predictors = useMemo(() => (board ? predictorsOf(board).map((p) => p.name) : []), [board]);
  const [predictor, setPredictorState] = useState(0);
  useEffect(() => { setPredictorState(0); }, [boardId]);
  const setPredictor = (i: number): void => { if (i >= 0 && i < predictors.length) setPredictorState(i); };

  const commentNotes = useMemo(() => new Map([...pins].flatMap(([id, list]) => (list.length ? [[id, [...list].sort((x, y) => y.n - x.n)[0]!.text] as const] : []))), [pins]);
  const done = cards.filter((c) => votes.get(c.id)).length;
  const status = readState.boardId === boardId ? readState.read : 'loading';
  const saved = status === 'ready' && !pinsOut.refused && !signedOut ? notices.find((entry) => entry.cardId === top?.id) : undefined;
  return {
    earlier: saved ? { text: saved.text, restore: () => {
      if (draftRef.current || writer.current !== pinsOut || pinsOut.refused || signedOutNow.current) return;
      review.forget([saved]);
      setDraft(saved.text, true);
    } } : null,
    predictors, predictor: Math.min(predictor, Math.max(0, predictors.length - 1)), setPredictor,
    // The setting shows one card's prediction (the slip); the end screen and Results stay sealed until shown, as
    // today's end and Results read isRevealed() only (engine :3549, :3804).
    round, pass: passIds ? { at: Math.min(at + 1, cards.length), of: cards.length } : null, startPass, jumpTo, revealed, reveal,
    each: { on: eachSet, set: setEach, possible: preds.length > 0, agent: preds.length > 1 ? null : (preds[0]?.name ?? (board ? agentName(board.spec) : 'Claude')) }, slip,
    board, copied, read: status === 'hidden' ? 'hidden' : pinsOut.refused ?? status, reload: () => void read(), cards, faces: faceMap, index: at, top, answers, votes, notes: commentNotes, done, last, enter,
    canRewind: steps.length > 0 || at > 0, rewindStep, answer, skip, previous, rewind, draft: draftOf?.opening === pinsOut.w && draftOf.cardId === top?.id ? draftOf.text : '', setDraft, sendDraft: (explicit = true) => commitDraft.current(false, explicit), startRound, pins, nextPin, pinAdd, pinEdit, pinMove, pinRemove,
    writing: () => pinsOut.busy.size > 0 || votesOut.current!.anyHeld() || draftRef.current !== null,
    voteOn,
    undoGrid,
    // This board's only.
    unsaved: new Map((board ? keptFor(board, readState) : []).map((e) => [e.cardId, { v: e.v, code: e.code }])),
    retrySaving: () => retryNow.current(),
  };
}
