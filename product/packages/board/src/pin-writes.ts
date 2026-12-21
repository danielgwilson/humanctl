// Queue pin writes in order per card. Each write sends the full list with earlier edits applied.
// The server accepts a single pin change at a time. On failure, restore the latest accepted list.
// A 409 also triggers a fresh read once the queue empties. Each write retains the Hidden flag it had
// when queued, even if the setting changes before the write reaches the server.

import { pinKey } from './busy.ts';
import type { BoardResult, PinView } from './views.ts';

export const samePin = (p: PinView, q: PinView | undefined): boolean =>
  !!q && p.n === q.n && p.t === q.t && p.text === q.text && p.x === q.x && p.y === q.y;

export type PinOp = 'add' | 'edit' | 'move' | 'remove';

export interface PinWriterDeps {
  /** The board these cards are on: its busy marks name it (busy.ts). */
  boardId: string;
  voterId: string | null | undefined;
  /** hidden: the flag the write was queued with (WriteOpts in views.ts). */
  send: (cardId: string, body: { pins: PinView[]; op: PinOp; pin: number; previous?: PinView; w?: number; h?: number }, hidden: boolean, keepalive: boolean) => Promise<BoardResult<unknown>>;
  /** Draw this list on the card. */
  show: (cardId: string, list: PinView[]) => void;
  /** A write failed: say so on the line. */
  failed: (pin: number, error: string, signedOut: boolean, uncertain?: boolean) => void;
  /** Another write landed first: read the board again. */
  reread: () => void;
  /** Card ids with a write on its way; a read keeps the page's list for them. */
  busy: Set<string>;
}

export interface PinWriter {
  /** The list the page holds for a card now. */
  now: (cardId: string) => PinView[] | undefined;
  /** A read's list, for a card with no write on its way. */
  seed: (cardId: string, list: PinView[]) => void;
  /** hidden: the card's board is hidden and showed when the write was made. */
  write: (cardId: string, list: PinView[], op: PinOp, pin: number, opts?: { size?: { w: number; h: number } | undefined; hidden?: boolean; keepalive?: boolean; saved?: () => void; onFail?: (status: number, signedOut?: boolean, hiddenBoard?: boolean) => void }) => Promise<void>;
}

export function pinWriter(d: PinWriterDeps): PinWriter {
  const now = new Map<string, PinView[]>();
  const acked = new Map<string, PinView[]>();
  const queue = new Map<string, Promise<void>>();
  const reread = new Set<string>();
  const key = (cardId: string): string => pinKey(d.boardId, cardId);
  return {
    now: (cardId) => now.get(cardId),
    seed(cardId, list) {
      if (d.busy.has(key(cardId))) return;
      now.set(cardId, list);
      acked.set(cardId, list);
    },
    write(cardId, list, op, pin, opts = {}) {
      const { size, hidden = false, keepalive = false, onFail } = opts;
      // Capture before advancing the local thread, including when the
      // next edit queues immediately behind an unconfirmed change.
      const previous = op === 'add' ? undefined : now.get(cardId)?.find(p => p.n === pin);
      if (op !== 'add' && !previous) {
        d.failed(pin, 'This comment changed. Check the latest comments.', false);
        onFail?.(409);
        if (queue.has(cardId)) reread.add(cardId);
        else d.reread();
        return Promise.resolve();
      }
      d.busy.add(key(cardId));
      now.set(cardId, list);
      d.show(cardId, list);
      const send = async (): Promise<void> => {
        const r = await d.send(cardId, { pins: list, op, pin, ...(previous ? { previous } : {}), ...(size ? { w: size.w, h: size.h } : {}) }, hidden, keepalive);
        const receipt = r.ok ? r.data as { boardId?: string; cardId?: string; voterId?: string; pins?: PinView[] } | null : null;
        const took = receipt?.pins;
        const hiddenBoard = !r.ok && r.status === 403 && (r.data as { hidden?: boolean } | null)?.hidden === true;
        const signedOut = !r.ok && r.signedOut;
        // A dropped reply can look like a failed write even after the
        // server saved it. Require a matching receipt before confirming.
        const confirmed = receipt?.boardId === d.boardId && receipt.cardId === cardId && !!d.voterId && receipt.voterId === d.voterId
          && Array.isArray(took) && took.length === list.length && list.every((p, i) => samePin(p, took[i]));
        if (confirmed) {
          acked.set(cardId, took);
          // An earlier failure may have rolled back the local list. A
          // later receipt confirms the whole thread even if the GET fails.
          if (queue.get(cardId) === next && now.get(cardId) !== list) {
            now.set(cardId, took);
            d.show(cardId, took);
          }
          opts.saved?.();
          return;
        }
        const back = acked.get(cardId) ?? [];
        now.set(cardId, back);
        d.show(cardId, back);
        const status = r.ok ? 0 : r.status;
        const uncertain = !signedOut && (status === 0 || status >= 500);
        d.failed(pin, r.ok ? 'Incomplete reply' : r.error, signedOut, uncertain);
        onFail?.(status, signedOut, hiddenBoard);
        if (uncertain || status === 404 || status === 409 || status === 412) reread.add(cardId);
      };
      const next = (queue.get(cardId) ?? Promise.resolve()).then(send, send);
      queue.set(cardId, next);
      return next.then(() => {
        if (queue.get(cardId) !== next) return;
        queue.delete(cardId);
        d.busy.delete(key(cardId));
        if (reread.delete(cardId)) d.reread();
      });
    },
  };
}
