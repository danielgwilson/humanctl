// The one write path: every domain write is events, each payload parsed with
// its schema from packages/api, appended and projected in one transaction,
// stamped with the actor and how it signed in (events.auth). Open waits hear
// about it through the bus.

import { EVENT_PAYLOADS, type WrittenEventType } from '@humanctl/api';
import { commit, type ActorRef, type Appended, type EventSource, type J } from '@humanctl/db';

import { boardPutFollows } from './board-card.ts';
import type { Actor, Deps, Touched } from './context.ts';

export interface Write {
  type: WrittenEventType; payload: J; idempotencyKey?: string | null; origin?: J | null;
  /** A write the server makes on its own in the same transaction, not the caller's: actor and auth system. */
  as?: 'system';
  /** Its time, when it carries an earlier one (an imported ask's marks, @humanctl/db askCarry). */
  at?: string;
}

/** The item or board a write is about, for the live stream's fences (routes/stream.ts). */
function touchedOf(w: Write): Touched | null {
  const p = w.payload as Record<string, unknown>;
  const item = p.item;
  if (item && typeof item === 'object') {
    const i = item as Record<string, unknown>;
    return { key: `${String(i.type)}:${String(i.host)}/${String(i.workspace)}/${String(i.id)}`, host: String(i.host) };
  }
  return typeof p.boardId === 'string' ? { boardId: p.boardId } : null;
}

export const actorRef = (a: Actor): ActorRef => (a.kind === 'user' ? `user:${a.userId}` : `token:${a.tokenId}`);

export function write(deps: Deps, actor: Actor, source: EventSource, given: Write[]): Appended[] {
  // A board put brings its feed card and its sealed calls (board-card.ts), in the same transaction.
  const at = new Date().toISOString();
  const writes = given.flatMap((w) => [w, ...boardPutFollows(deps.folder.db, actor, w, at)]);
  const events = writes.map((w) => ({
    type: w.type,
    ownerId: actor.ownerId,
    actor: w.as === 'system' ? ('system' as const) : actorRef(actor),
    auth: w.as === 'system' ? ('system' as const) : actor.auth,
    ...(w.at ? { createdAt: w.at } : {}),
    source,
    payload: EVENT_PAYLOADS[w.type].parse(w.payload) as J,
    idempotencyKey: w.idempotencyKey ?? null,
    origin: w.origin ?? null,
  }));
  const out = commit(deps.folder.db, events).events;
  const top = Math.max(...out.map((e) => e.seq));
  if (out.some((e) => !e.deduped)) deps.bus.committed(top, actor.ownerId, writes.map(touchedOf).filter((t): t is Touched => t !== null));
  return out;
}
