// Store unsent votes on the device so a slow queue or a closed page can recover on the next load.
// Each entry belongs to one board, voter and card. Keep the latest answer and its Idempotency-Key,
// earlier write IDs from this run, and the server’s initial vote (`base`).
//
// On reload, a matching latest ID confirms delivery. If the server still has an earlier write from this
// device or the unchanged base vote, resend the latest answer under its original ID. Otherwise another
// device has voted, so discard the local entry.

import { storageKey } from './storage.ts';

/** What the server holds for a card: the write that set it (null when that write carried no id), its answer, and
 *  when it was cast. */
export interface ServerVote { id: string | null; v: string; at: string | null }

export interface OutboxStore {
  get: (key: string) => string | null;
  set: (key: string, value: string) => void;
  remove: (key: string) => void;
}

export interface Unsent {
  v: string;
  /** The newest write's id. */
  id: string;
  /** The run's earlier writes, all this device's. */
  ids: string[];
  base: ServerVote;
  each?: boolean;
  undo?: boolean;
}

export interface VoteOutbox {
  /** A write is queued: v the answer, id its write id, base what the server holds for the card as far as the page
   *  knows (used when this write starts a run). */
  queued: (cardId: string, v: string, id: string, base: ServerVote, flags: { each?: boolean; undo?: boolean }) => void;
  /** The server took the write with this id (writes to one card land in order). */
  acked: (cardId: string, id: string) => void;
  /** Drop a refused write only while it is still the newest answer for this card. */
  dropped: (cardId: string, id: string) => void;
  /** On a read: the cards whose newest answer did not land, to send again; entries that landed or were overtaken go. */
  resend: (held: Map<string, ServerVote>) => Array<{ cardId: string } & Unsent>;
}

/** Keep writes with no response or a server error for the next load. Retry signed-out writes after sign-in.
 *  Drop other client errors because sending the same write again would fail. */
export const keepAfter = (r: { status: number; signedOut: boolean }): boolean => r.status === 0 || r.status >= 500 || r.signedOut;

/** Error code for the save failure banner. */
export function failCode(r: { status: number; signedOut: boolean }): string {
  if (r.status === 401 || r.status === 403) return 'not_granted';
  // Treat an expired gateway session that redirects the request as an outage.
  if (r.signedOut) return 'unavailable';
  if (r.status === 400 || r.status === 413) return 'invalid_argument';
  if (r.status === 404) return 'not_found';
  if (r.status === 429) return 'resource_exhausted';
  return 'unavailable';
}

/** Fall back to memory if localStorage is blocked or full so the page can retry on its next read.
 *  An in-memory value takes precedence because it is newer than the stored copy. */
export function pageStore(storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): OutboxStore {
  const memory = new Map<string, string>();
  return {
    get(k) {
      const mine = memory.get(k);
      if (mine !== undefined) return mine;
      try { return storage().getItem(k); } catch { return null; }
    },
    set(k, v) {
      try { storage().setItem(k, v); memory.delete(k); } catch { memory.set(k, v); }
    },
    remove(k) {
      memory.delete(k);
      try { storage().removeItem(k); } catch { /* storage off: memory was the copy */ }
    },
  };
}

/** The store key for a board and voter. */
export const outboxKey = (boardId: string, voterId: string | null): string => storageKey(`hub:votes-out:${boardId}:${voterId ?? 'me'}`);

/** Nothing written since the run began: the same write, or with no write id the same answer at the same time. */
const unchanged = (base: ServerVote, now: ServerVote): boolean =>
  base.id !== null ? now.id === base.id : now.id === null && now.v === base.v && now.at === base.at;

export function voteOutbox(store: OutboxStore, key: string): VoteOutbox {
  const read = (): Map<string, Unsent> => {
    try {
      const v = JSON.parse(store.get(key) ?? 'null') as Record<string, Unsent> | null;
      return new Map(v && typeof v === 'object' ? Object.entries(v).filter(([, e]) => typeof e?.id === 'string' && Array.isArray(e.ids) && Boolean(e.base)) : []);
    } catch {
      return new Map();
    }
  };
  const write = (all: Map<string, Unsent>): void => {
    try {
      if (all.size) store.set(key, JSON.stringify(Object.fromEntries(all)));
      else store.remove(key);
    } catch { /* storage off: this opening's writes still go out */ }
  };
  // A previous opening of the board can still receive a response after a newer vote replaced its entry.
  const settle = (cardId: string, id: string): void => {
    const all = read();
    if (all.get(cardId)?.id !== id) return;
    all.delete(cardId);
    write(all);
  };
  return {
    queued(cardId, v, id, base, flags) {
      const all = read();
      const was = all.get(cardId);
      all.set(cardId, { v, id, ids: was ? [...was.ids, was.id] : [], base: was ? was.base : base, ...(flags.each ? { each: true } : {}), ...(flags.undo ? { undo: true } : {}) });
      write(all);
    },
    acked: settle,
    dropped: settle,
    resend(held) {
      const all = read();
      const out: Array<{ cardId: string } & Unsent> = [];
      for (const [cardId, e] of all) {
        const now = held.get(cardId);
        const mine = now !== undefined && now.id !== null && e.ids.includes(now.id);
        if (!now || now.id === e.id || !(mine || unchanged(e.base, now))) { all.delete(cardId); continue; }
        out.push({ cardId, ...e });
      }
      write(all);
      return out;
    },
  };
}

/** A new write id: random enough that two devices never share one. */
export function newWriteId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
