// A put on a board id the server already has: compare the cards it holds with the ones this put sends, by card
// id and card number. Votes, notes, pins and the talk track join on card numbers, and a card the new board lacks
// takes its answers off the page, so a card with an answer that is missing or renumbered stops the put unless --force.

import { ApiError, CLI_NAME, type BoardSpec } from '@humanctl/api';
import { votableCards } from '@humanctl/board/spec';

import { clientFor, EXIT, json, type Io } from './io.ts';

export interface CardChange { id: string; from: number | null; to: number | null; answers: number }
export interface Changes {
  /** False on a first put: the server has no board with this id. */
  existing: boolean;
  added: Array<{ id: string; n: number | null }>;
  removed: CardChange[];
  renumbered: CardChange[];
  /** Cards that hold an answer and are removed or renumbered: what stops the put. */
  blocked: CardChange[];
}

/** A vote and the comments on one card: 1 per vote, 1 per comment. A note is a comment in `pins`; `note` only counts from a server that has not folded it. */
const answersOn = (c: { vote: string | null; note: string | null; pins: unknown[] }): number => (c.vote ? 1 : 0) + (c.pins.length || (c.note ? 1 : 0));

/** The server's board against the one to put. Null when the server cannot be asked and the caller may go on (dry run). */
export async function compareBoard(io: Io, id: string, spec: BoardSpec, dryRun: boolean): Promise<Changes | null> {
  let client;
  try { client = clientFor(io).client; } catch (e) { if (dryRun) return null; throw e; }
  let old;
  try { old = await client.getBoard(id); } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { existing: false, added: [], removed: [], renumbered: [], blocked: [] };
    if (dryRun) return null;
    throw e;
  }
  const next = new Map(votableCards(spec).map((c) => [c.id, c.n]));
  const was = new Map(old.cardList.map((c) => [c.id, c]));
  const out: Changes = { existing: true, added: [], removed: [], renumbered: [], blocked: [] };
  for (const [cid, n] of next) if (!was.has(cid)) out.added.push({ id: cid, n });
  for (const [cid, c] of was) {
    const answers = answersOn(c);
    if (!next.has(cid)) { const ch = { id: cid, from: c.n, to: null, answers }; out.removed.push(ch); if (answers) out.blocked.push(ch); continue; }
    const to = next.get(cid) ?? null;
    if (to !== c.n) { const ch = { id: cid, from: c.n, to, answers }; out.renumbered.push(ch); if (answers) out.blocked.push(ch); }
  }
  return out;
}

const num = (n: number | null): string => (n === null ? 'no number' : `number ${n}`);
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

export function changeLines(c: Changes): string[] {
  const out: string[] = [];
  if (c.added.length) out.push(`added ${plural(c.added.length, 'card')}: ${c.added.map((a) => a.id).join(', ')}`);
  for (const r of c.removed) out.push(`removed ${r.id} (${num(r.from)}, ${plural(r.answers, 'answer')} lost)`);
  for (const r of c.renumbered) out.push(`renumbered ${r.id}: ${num(r.from)} to ${num(r.to)} (${plural(r.answers, 'answer')})`);
  return out;
}

/**
 * Runs the check for a put. Returns an exit code when the put must not go on (blocked, or a dry run), else null with
 * `changes` for the caller's output. A first put returns changes with existing false and prints nothing.
 */
export async function checkReput(io: Io, id: string, spec: BoardSpec, o: { force: boolean; dryRun: boolean }): Promise<{ code: number | null; changes: Changes | null }> {
  const changes = await compareBoard(io, id, spec, o.dryRun);
  if (!changes?.existing) return { code: null, changes };
  const lines = changeLines(changes);
  const stop = changes.blocked.length > 0 && !o.force;
  if (stop) {
    io.err(`${CLI_NAME}: boards put ${id} would drop or renumber cards that have answers:`);
    for (const b of changes.blocked) io.err(`  ${b.id}: ${b.to === null ? 'missing from this board' : `${num(b.from)} became ${num(b.to)}`}, ${plural(b.answers, 'answer')}`);
    io.err(`${CLI_NAME}: nothing was sent. Keep those cards and their numbers, or add --force to put anyway.`);
    if (o.dryRun) json(io, { ok: false, dryRun: true, boardId: id, changes });
    return { code: EXIT.failed, changes };
  }
  if (io.tty && lines.length) for (const l of lines) io.err(`${CLI_NAME}: ${l}`);
  return { code: null, changes };
}
