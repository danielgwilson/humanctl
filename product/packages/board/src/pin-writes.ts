// Queue pin writes in order per card. Each write sends the full list with earlier edits applied.
// The server accepts a single pin change at a time. On failure, restore the latest accepted list.
// A 409 also triggers a fresh read once the queue empties. Each write retains the Hidden flag it had
// when queued, even if the setting changes before the write reaches the server.

import { pinKey } from './busy.ts';
import type { BoardResult, PinView } from './views.ts';

export type PinOp = 'add' | 'edit' | 'move' | 'remove';

export interface PinWriterDeps {
  /** The board these cards are on: its busy marks name it (busy.ts). */
  boardId: string;
  /** hidden: the flag the write was queued with (WriteOpts in views.ts). */
  send: (cardId: string, body: { pins: PinView[]; op: PinOp; pin: number; w?: number; h?: number }, hidden: boolean, keepalive: boolean) => Promise<BoardResult<unknown>>;
  /** Draw this list on the card. */
  show: (cardId: string, list: PinView[]) => void;
  /** A write failed: say so on the line. */
  failed: (pin: number, error: string, signedOut: boolean) => void;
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
  write: (cardId: string, list: PinView[], op: PinOp, pin: number, opts?: { size?: { w: number; h: number } | undefined; hidden?: boolean; keepalive?: boolean; onFail?: () => void }) => Promise<void>;
}

export function pinWriter(d: PinWriterDeps): PinWriter {
  const now = new Map<string, PinView[]>();
  const acked = new Map<string, PinView[]>();
  const queue = new Map<string, Promise<void>>();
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
      d.busy.add(key(cardId));
      now.set(cardId, list);
      d.show(cardId, list);
      let reread = false;
      const send = async (): Promise<void> => {
        const r = await d.send(cardId, { pins: list, op, pin, ...(size ? { w: size.w, h: size.h } : {}) }, hidden, keepalive);
        if (r.ok) {
          const took = (r.data as { pins?: PinView[] } | null)?.pins;
          acked.set(cardId, Array.isArray(took) ? took : list);
          return;
        }
        const back = acked.get(cardId) ?? [];
        now.set(cardId, back);
        d.show(cardId, back);
        d.failed(pin, r.error, r.signedOut);
        onFail?.();
        if (r.status === 409) reread = true;
      };
      const next = (queue.get(cardId) ?? Promise.resolve()).then(send, send);
      queue.set(cardId, next);
      return next.then(() => {
        if (queue.get(cardId) !== next) return;
        queue.delete(cardId);
        d.busy.delete(key(cardId));
        if (reread) d.reread();
      });
    },
  };
}
