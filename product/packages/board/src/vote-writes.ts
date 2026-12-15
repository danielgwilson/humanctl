// Send votes and undos in order per card. This keeps a separate log entry for every write and prevents
// two quick undos from reaching the server in reverse order. Only the newest write can restore the last
// accepted answer after a failure.

import { holdsAnswer, voteState, type VoteEvent, type VoteState } from './vote-state.ts';
import { keepAfter } from './vote-outbox.ts';
import type { BoardResult } from './views.ts';

export { voteKey } from './busy.ts';

export type VoteFailure = Extract<BoardResult<unknown>, { ok: false }>;

export interface VoteWriter {
  /** The card's vote state, or null with no vote activity (vote-state.ts). The one place the page asks. */
  status: (key: string) => VoteState | null;
  /** A write is queued or on its way for the card: a read keeps the page's answer. */
  holds: (key: string) => boolean;
  /** The latest answer still on its way, including an empty undo. The screen may have since drawn another board. */
  pending: (key: string) => string | undefined;
  /** Any card holds an answer. */
  anyHeld: () => boolean;
  /** A read or a landed outbox entry says the server has the card's answer: a kept card leaves `kept`. */
  clear: (key: string) => void;
  /**
   * Queues a write behind any on its way for the card. `key` names the card on its board (voteKey); `prev` is the
   * answer the page showed before it; `send` makes the request; `failed` runs when this write fails and is the card's
   * newest, with the answer to put back.
   */
  write: (key: string, v: string, prev: string, send: () => Promise<BoardResult<unknown>>, failed: (r: VoteFailure, back: string) => void) => Promise<void>;
}

/** Retry a missing response or 5xx up to three times, waiting 300 to 1,200 ms between attempts.
 *  A refusal or sign-out ends this attempt. */
export const RETRIES = 3;
const retryable = (r: BoardResult<unknown>): boolean => !r.ok && !r.signedOut && (r.status === 0 || r.status >= 500);
const backoff = (): Promise<void> => new Promise((done) => { setTimeout(done, 300 + Math.random() * 900); });

/** wait: the pause before a retry (tests pass one that does not wait). Each card's state is in voteStatus (vote-state.ts). */
export function voteWriter(wait: () => Promise<void> = backoff): VoteWriter {
  const tail = new Map<string, Promise<void>>();
  // Per card: its state, the newest write, and the last answer the server took.
  const cards = new Map<string, { state: VoteState | null; newest: { v: string }; acked: string }>();
  const move = (key: string, e: VoteEvent): void => {
    const c = cards.get(key);
    if (!c) return;
    c.state = voteState(c.state, e);
  };
  return {
    status: (key) => cards.get(key)?.state ?? null,
    holds: (key) => holdsAnswer(cards.get(key)?.state ?? null),
    pending(key) {
      const c = cards.get(key);
      if (!c || !holdsAnswer(c.state)) return undefined;
      return c.state === 'reverted' ? c.acked : c.newest.v;
    },
    anyHeld: () => [...cards.values()].some((c) => holdsAnswer(c.state)),
    clear(key) {
      move(key, 'clear');
      if (cards.get(key)?.state === null) cards.delete(key);
    },
    write(key, v, prev, send, failed) {
      const mine = { v };
      // The first write of a run starts from what the page showed, which is what the server holds.
      const c = cards.get(key) ?? { state: null, newest: mine, acked: prev };
      if (!tail.has(key)) c.acked = prev;
      c.newest = mine;
      cards.set(key, c);
      move(key, 'write');
      const once = async (): Promise<BoardResult<unknown>> => {
        try {
          return await send();
        } catch (e) {
          return { ok: false, status: 0, error: (e as Error).message, signedOut: false };
        }
      };
      const run = async (): Promise<void> => {
        move(key, 'start');
        let r = await once();
        for (let n = 0; n < RETRIES && retryable(r); n += 1) {
          await wait();
          r = await once();
        }
        if (r.ok) {
          c.acked = v;
          if (c.newest === mine) move(key, 'ack');
        } else if (c.newest === mine) {
          move(key, keepAfter(r) ? 'keep' : 'revert');
          failed(r, c.acked);
        }
      };
      const next = (tail.get(key) ?? Promise.resolve()).then(run);
      tail.set(key, next);
      return next.then(() => {
        if (tail.get(key) !== next) return;
        tail.delete(key);
        move(key, 'settle');
        if (c.state === null) cards.delete(key);
      });
    },
  };
}
