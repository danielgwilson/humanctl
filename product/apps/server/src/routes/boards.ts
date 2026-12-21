// Boards: an agent puts board JSON, the person votes card by card, the agent
// reads or waits for the votes.

import crypto from 'node:crypto';

import { cardsChange, cardsMark, routes, votableCards } from '@humanctl/api';
import { parseJson, Statements, type J } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import { carriedWrites } from '../board-carry.ts';
import type { AppEnv, Deps } from '../context.ts';
import { boardSummary, boardView, getBoardRow, isHiddenBoard, listBoards, notesFor, ownerVoter, pinsFor, votesFor } from '../reads/boards.ts';
import { searchBoards } from '../reads/board-search.ts';
import { boardTiles, withTiles } from '../reads/board-tiles.ts';
import { readQueue, readRun } from '../reads/run.ts';
import { readTasteProfile } from '../reads/taste.ts';
import { HIDDEN_BOARD, hiddenBoardRefusal, seesHiddenBoards } from '../reads/board-access.ts';
import { LOCKED, lockedFor } from '../lock/gate.ts';
import { waitStream } from '../sse.ts';
import { write } from '../write.ts';

/** A picture card's file: the only cards that take pins (board.template.html canPin :1828, kind image with a file). */
function pictureOf(spec: J, cardId: string): string | null {
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
  for (const sec of list(spec.sections)) for (const fam of list(sec.families)) for (const it of list(fam.items)) {
    if (it.id !== cardId) continue;
    const file = typeof it.file === 'string' && it.file ? it.file : null;
    const kind = typeof it.kind === 'string' && it.kind ? it.kind : file ? 'image' : 'statement';
    return kind === 'image' ? file : null;
  }
  return null;
}

export function boardRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  const viewer = (a: { kind: string; ownerId: string; voterId?: string | null }): string | null => (a.kind === 'user' ? a.voterId ?? null : ownerVoter(db, a.ownerId));

  app.openapi(routes.boardPut, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const host = a.kind === 'token' ? a.host : null;
    const d = can(a, 'board.put', host);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const prev = getBoardRow(db, a.ownerId, boardId);
    const prevHost = prev ? (typeof prev.host === 'string' ? prev.host : null) : undefined;
    if (prevHost !== undefined && prevHost !== host) return c.json({ ok: false as const, error: `board ${boardId} belongs to ${prevHost ?? 'no host'}; pick another id` }, 403);
    const { spec, origin, workspace, files: named } = c.req.valid('json');
    const meta = spec.meta;
    const cards = votableCards(spec).length;
    // Count visible changes for the Taste badge and the new card count.
    const diff = prev ? cardsChange(cardsMark(parseJson<J>(prev.spec, {})), cardsMark(spec)) : null;
    // The repo determines the board tile's color. The workspace keys the feed card. Imported cards keep their keys
    // (board-card.ts).
    const from = host ? { ...(origin ?? {}), host, ...(workspace ? { workspace } : {}) } : null;
    const agent = meta.agent ?? origin?.agent;
    const key = c.req.valid('header')['idempotency-key'];
    const [ev] = write(deps, a, 'api', [{
      type: 'board.put',
      idempotencyKey: key ? `board:${boardId}:${key}` : null,
      origin: from,
      payload: {
        boardId, ...(meta.boardId ? { boardKey: meta.boardId } : {}), title: meta.title, ...(meta.description ? { summary: meta.description } : {}),
        ...(agent ? { agent } : {}), ...(from ? { origin: from } : {}),
        cards, voters: meta.voters ?? [], solo: meta.voterMode !== 'group', sitting: meta.sitting ?? 1,
        entry: '', files: 0, bytes: Buffer.byteLength(JSON.stringify(spec)), spec: spec as J,
        ...(diff ? { change: { at: new Date().toISOString(), ...diff } } : {}),
        // Always include `named`, even when empty. The projection treats its absence as a legacy event.
        named: named ?? {},
      },
    // Carry answers for every voter in the board transaction. Skip existing answers and those with a history on this
    // card (board-carry.ts).
    }, ...carriedWrites(db, a.ownerId, boardId, spec as J, new Date().toISOString())]);
    return c.json({ ok: true as const, boardId, cards, seq: ev!.seq, deduped: ev!.deduped, url: `/taste/${encodeURIComponent(boardId)}/` }, 200);
  });

  app.openapi(routes.boardList, (c) => {
    const a = c.get('actor');
    const d = can(a, 'board.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const boards = listBoards(db, a.ownerId, a.kind === 'token' ? a.host : null, viewer(a), seesHiddenBoards(a, c.req.valid('query'), 'list'));
    // Only the person receives tiles because the preview can reveal their Love and Like votes.
    return c.json({ boards: a.kind === 'user' ? withTiles(db, a.ownerId, viewer(a), boards) : boards }, 200);
  });

  // Search cards and the voter's notes and include the board in each result.
  app.openapi(routes.boardSearch, (c) => {
    const a = c.get('actor');
    const d = can(a, 'board.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const q = c.req.valid('query');
    return c.json({ hits: searchBoards(db, a.ownerId, a.kind === 'token' ? a.host : null, viewer(a), q.q, seesHiddenBoards(a, q, 'list')) }, 200);
  });

  // The streak, the voting days and the profile on the Taste tab, and an agent's read of the same numbers.
  app.openapi(routes.tasteProfile, (c) => {
    const a = c.get('actor');
    const d = can(a, 'board.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    // Expose hidden board names only with ?hidden=1. A token's profile covers only its own host's boards.
    return c.json({ profile: readTasteProfile(db, a.ownerId, a.kind === 'token' ? a.host : null, viewer(a), c.req.valid('query').hidden === '1') }, 200);
  });

  // Up next: the run across boards, from what this device remembers of it.
  app.openapi(routes.tasteRun, (c) => {
    const a = c.get('actor');
    const d = can(a, 'board.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const b = c.req.valid('json');
    const mem = { played: b.played ?? [], skip: b.skip ?? {}, resume: b.resume ?? null };
    // Request hidden boards through ?hidden=1 or the hidden flag in the request body. Apply the same lock check to
    // both. Tokens remain limited to their own host's boards.
    if (b.hidden === true && lockedFor(c, deps)) return c.json(LOCKED, 401);
    const asked = b.hidden === true ? { hidden: '1' as const } : c.req.valid('query');
    return c.json(readRun(db, a.ownerId, a.kind === 'token' ? a.host : null, viewer(a), mem, b.limit ?? 12, b.after ?? null, seesHiddenBoards(a, asked, 'list')), 200);
  });

  // The queue and upcoming run include hidden boards only with ?hidden=1. Tokens see only their own host.
  app.openapi(routes.tasteQueue, (c) => {
    const a = c.get('actor');
    const d = can(a, 'board.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    const q = c.req.valid('query');
    const host = a.kind === 'token' ? a.host : null;
    const { queue, run } = readQueue(db, a.ownerId, host, viewer(a), q.limit ?? 12, q.hidden === '1');
    return c.json({ ok: true as const, queue, run, ...(host ? { scope: { host } } : {}) }, 200);
  });

  app.openapi(routes.boardGet, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'board.read', row ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const hidden = isHiddenBoard(db, a.ownerId, row);
    const no = hiddenBoardRefusal(db, a, row, c.req.valid('query'));
    if (no) return c.json(no, 403);
    const view = a.kind === 'user' ? { ...boardView(db, row, viewer(a)), ...boardTiles(db, a.ownerId, viewer(a), boardId).get(boardId) } : boardView(db, row, viewer(a));
    return c.json(hidden ? { ...view, hidden: true } : view, 200);
  });

  // Avoid recording another open within the hour unless the board has changed since the last one.
  app.openapi(routes.boardOpened, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const d = can(a, 'vote.set');
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person opens a board' : d.error }, 403);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    // Record opens of hidden boards when the person has made them visible.
    if (hiddenBoardRefusal(db, a, row, c.req.valid('query'))) return c.json(HIDDEN_BOARD, 403);
    const at = new Date().toISOString();
    const was = typeof row.opened_at === 'string' ? row.opened_at : null;
    const change = parseJson<J>(row.change, {});
    const changeAt = typeof change.at === 'string' ? change.at : null;
    if (was && (!changeAt || was > changeAt) && Date.parse(at) - Date.parse(was) < 3600e3) return c.json({ ok: true as const, openedAt: was }, 200);
    write(deps, a, 'page', [{ type: 'board.opened', payload: { boardId, at } }]);
    return c.json({ ok: true as const, openedAt: at }, 200);
  });

  // The person can start the board's next round from the end screen.
  app.openapi(routes.boardSitting, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const d = can(a, 'vote.set');
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person opens a round' : d.error }, 403);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    // A person opens a hidden board's next round while hidden things show (?hidden=1), as every other board write.
    const hidden = isHiddenBoard(db, a.ownerId, row);
    if (hidden && !seesHiddenBoards(a, c.req.valid('query'), 'read')) return c.json(HIDDEN_BOARD, 403);
    const { sitting } = c.req.valid('json');
    const built = Number(row.sitting) || 1;
    const last = Math.max(built, ...votableCards(parseJson<J>(row.spec, {})).map((x) => x.sitting));
    if (sitting < built || sitting > last) return c.json({ ok: false as const, error: `sitting must be a whole number from ${built} to ${last}` }, 400);
    write(deps, a, 'page', [{ type: 'board.sitting', payload: { boardId, sitting } }]);
    // Flagged as the read is, so the page keeps asking for the board's pictures and writes with ?hidden=1.
    const view = { ...boardView(db, getBoardRow(db, a.ownerId, boardId)!, viewer(a)), ...boardTiles(db, a.ownerId, viewer(a), boardId).get(boardId) };
    return c.json(hidden ? { ...view, hidden: true } : view, 200);
  });

  // A person or an agent on the board's host can change the archive flag, tags and project in one board.meta.set
  // event. Keep omitted fields intact so concurrent edits to different fields do not overwrite one another. Votes,
  // notes and pins are independent.
  app.openapi(routes.boardMeta, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const d = can(a, 'board.meta', a.kind === 'token' ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (a.kind === 'user' && isHiddenBoard(db, a.ownerId, row) && !seesHiddenBoards(a, c.req.valid('query'), 'read')) return c.json(HIDDEN_BOARD, 403);
    const req = c.req.valid('json');
    const key = c.req.valid('header')['idempotency-key'];
    const [ev] = write(deps, a, a.kind === 'user' ? 'page' : 'api', [{
      type: 'board.meta.set',
      idempotencyKey: key ? `board.meta:${boardId}:${key}` : null,
      payload: { boardId, ...(req.archived !== undefined ? { archived: req.archived } : {}), ...(req.tags !== undefined ? { tags: req.tags } : {}), ...(req.project !== undefined ? { project: req.project } : {}) },
    }]);
    const now = boardSummary(db, getBoardRow(db, a.ownerId, boardId)!, null);
    return c.json({ ok: true as const, boardId, archived: now.archived, tags: now.tags, project: now.project, projectSet: now.projectSet, deduped: ev!.deduped }, 200);
  });

  // Only the person can set the board's cover in the Taste grid. The event stays out of the agent stream. Setting a
  // cover requires an image, but removing the cover always works.
  app.openapi(routes.coverSet, (c) => {
    const a = c.get('actor');
    const { boardId, cardId } = c.req.valid('param');
    const d = can(a, 'board.cover');
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only the person sets a cover' : d.error }, 403);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    if (isHiddenBoard(db, a.ownerId, row) && !seesHiddenBoards(a, c.req.valid('query'), 'read')) return c.json(HIDDEN_BOARD, 403);
    const spec = parseJson<J>(row.spec, {});
    if (!votableCards(spec).some((x) => x.id === cardId)) return c.json({ ok: false as const, error: 'no such card' }, 404);
    const { on } = c.req.valid('json');
    if (on && !pictureOf(spec, cardId)) return c.json({ ok: false as const, error: 'this card has no picture' }, 400);
    write(deps, a, 'page', [{ type: 'board.cover.set', payload: { boardId, cardId, on } }]);
    return c.json({ ok: true as const, cover: boardTiles(db, a.ownerId, viewer(a), boardId).get(boardId)?.cover ?? null }, 200);
  });

  app.openapi(routes.vote, (c) => {
    const a = c.get('actor');
    const { boardId, cardId } = c.req.valid('param');
    const d = can(a, 'vote.set');
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person votes' : d.error }, 403);
    if (!a.voterId) return c.json({ ok: false as const, error: 'this account has no voter id yet; run the install' }, 403);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const hidden = isHiddenBoard(db, a.ownerId, row);
    if (hidden && !seesHiddenBoards(a, c.req.valid('query'), 'read')) return c.json(HIDDEN_BOARD, 403);
    const spec = parseJson<J>(row.spec, {});
    const card = votableCards(spec).find((x) => x.id === cardId);
    if (!card) return c.json({ ok: false as const, error: 'no such card on this board' }, 404);
    const { v, each, undo } = c.req.valid('json');
    // Preserve answers outside the current judge's options, including those from earlier builds.
    const prev = votesFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId)?.v ?? '';
    const t = new Date().toISOString();
    const key = c.req.valid('header')['idempotency-key'];
    const logId = `${a.voterId}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    // Mark the vote and its log entry when predictions are visible after each answer. Log both clearing an answer
    // and restoring a previous answer as undo actions, matching the board engine's undoLast.
    const common = { t, prev, ...(card.n !== null ? { n: card.n } : {}), sitting: card.sitting, ...(each && v && !undo ? { each: true } : {}), ...(undo ? { undo: true } : {}) };
    // Commit the vote and its log entry together.
    write(deps, a, 'page', [
      // Return the vote's write key as `wid` so the page can distinguish its pending writes from answers sent by
      // another device.
      { type: 'vote.set', idempotencyKey: key ? `vote:${boardId}:${cardId}:${key}` : null, payload: { boardId, voterId: a.voterId, cardId, op: 'set', data: { v, ...common, by: a.userId, ...(key ? { wid: key } : {}) } } },
      { type: 'board.log', idempotencyKey: key ? `vote-log:${boardId}:${cardId}:${key}` : null, payload: { boardId, logId, op: 'set', data: { voter: a.voterId, item: cardId, v, action: v && !undo ? 'vote' : 'undo', ...common } } },
    ]);
    const stored = votesFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId)!;
    return c.json(stored, 200);
  });

  app.openapi(routes.note, (c) => {
    const a = c.get('actor');
    const { boardId, cardId } = c.req.valid('param');
    const d = can(a, 'note.set');
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person writes a note' : d.error }, 403);
    if (!a.voterId) return c.json({ ok: false as const, error: 'this account has no voter id yet; run the install' }, 403);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const hidden = isHiddenBoard(db, a.ownerId, row);
    if (hidden && !seesHiddenBoards(a, c.req.valid('query'), 'read')) return c.json(HIDDEN_BOARD, 403);
    const card = votableCards(parseJson<J>(row.spec, {})).find((x) => x.id === cardId);
    if (!card) return c.json({ ok: false as const, error: 'no such card on this board' }, 404);
    const text = c.req.valid('json').text.trim();
    const prev = notesFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId);
    // Skip a write when the text is unchanged.
    if (prev && prev.text === text) return c.json(prev, 200);
    const t = new Date().toISOString();
    const logId = `${a.voterId}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    write(deps, a, 'page', [
      { type: 'board_note.set', payload: { boardId, voterId: a.voterId, cardId, op: 'set', data: { text, t, by: a.userId } } },
      { type: 'board.log', payload: { boardId, logId, op: 'set', data: { voter: a.voterId, item: cardId, action: 'note', text, t, ...(card.n !== null ? { n: card.n } : {}), sitting: card.sitting } } },
    ]);
    return c.json(notesFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId)!, 200);
  });

  // Pins on a card's picture (board.template.html pinSave :1926-1937): the whole list as one document, and a log
  // line for the pin that changed. A vote's undo never touches them.
  app.openapi(routes.pins, (c) => {
    const a = c.get('actor');
    const { boardId, cardId } = c.req.valid('param');
    const d = can(a, 'note.set');
    if (!d.ok || a.kind !== 'user') return c.json({ ok: false as const, error: d.ok ? 'only a person pins a note' : d.error }, 403);
    if (!a.voterId) return c.json({ ok: false as const, error: 'this account has no voter id yet; run the install' }, 403);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    if (hiddenBoardRefusal(db, a, row, c.req.valid('query'))) return c.json(HIDDEN_BOARD, 403);
    const spec = parseJson<J>(row.spec, {});
    const card = votableCards(spec).find((x) => x.id === cardId);
    if (!card) return c.json({ ok: false as const, error: 'no such card on this board' }, 404);
    // Any card can take comments without coordinates. Only picture cards support pins at specific locations.
    const file = pictureOf(spec, cardId);
    const body = c.req.valid('json');
    if (!file && body.pins.some((p) => p.x !== undefined)) return c.json({ ok: false as const, error: 'only a picture card takes pins on a spot' }, 400);
    const seen = new Set<number>();
    for (const p of body.pins) {
      if (seen.has(p.n)) return c.json({ ok: false as const, error: `pin ${p.n} appears twice` }, 400);
      seen.add(p.n);
    }
    const changed = body.pins.find((p) => p.n === body.pin);
    if (body.op !== 'remove' && !changed) return c.json({ ok: false as const, error: `pin ${body.pin} is not in the list` }, 400);
    if (body.op === 'remove' && changed) return c.json({ ok: false as const, error: `pin ${body.pin} is still in the list` }, 400);
    // The list must be the stored one changed only at this pin, so a page holding an old list cannot drop or rewrite
    // the others: an add brings a pin that is not there, an edit changes its note, a move its spot, a remove takes it
    // out. Anything else answers 409 and the page reads the board again.
    const stored = pinsFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId)?.pins ?? [];
    const before = stored.find((p) => p.n === body.pin);
    const same = (x: { x?: number; y?: number; text: string; t: string }, y: { x?: number; y?: number; text: string; t: string }): boolean => x.x === y.x && x.y === y.y && x.text === y.text && x.t === y.t;
    // Removing a comment frees its number for reuse. Check the original content too.
    const previous = body.previous;
    if (previous && (!before || body.op === 'add' || previous.n !== body.pin || !same(previous, before))) {
      return c.json({ ok: false as const, error: 'This comment changed. Check the latest comments.' }, 409);
    }
    const others = (list: typeof stored): Map<number, (typeof stored)[number]> => new Map(list.filter((p) => p.n !== body.pin).map((p) => [p.n, p]));
    const was0 = others(stored);
    const now0 = others(body.pins);
    const restSame = was0.size === now0.size && [...was0].every(([n, p]) => { const q = now0.get(n); return Boolean(q && same(p, q)); });
    const fits = restSame && (
      body.op === 'add' ? !before
        : body.op === 'remove' ? Boolean(before)
          : Boolean(before && changed && (body.op === 'edit' ? before.x === changed.x && before.y === changed.y : before.text === changed.text)));
    if (!fits) return c.json({ ok: false as const, error: `the pins on this card changed since this page read them; read the board again (pin ${body.pin}, ${body.op})` }, 409);
    const t = new Date().toISOString();
    // The picture's pixel size rides along from the last write when this one does not carry it (an edited note).
    const was = new Statements(db).get('SELECT data FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?', a.ownerId, boardId, a.voterId, cardId);
    const old = parseJson<J>(was?.data, {});
    const w = body.w ?? (typeof old.w === 'number' ? old.w : undefined);
    const h = body.h ?? (typeof old.h === 'number' ? old.h : undefined);
    const vote = votesFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId)?.v ?? '';
    const logId = `${a.voterId}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    write(deps, a, 'page', [
      { type: 'pin.set', payload: { boardId, voterId: a.voterId, cardId, op: 'set', data: { pins: body.pins, ...(file ? { file } : {}), ...(w ? { w } : {}), ...(h ? { h } : {}), ...(typeof old.fromNote === 'number' && body.pins.some((p) => p.n === old.fromNote) ? { fromNote: old.fromNote } : {}), t, by: a.userId } } },
      { type: 'board.log', payload: { boardId, logId, op: 'set', data: {
        voter: a.voterId, item: cardId, action: 'pin', v: vote, prev: vote, t, ...(card.n !== null ? { n: card.n } : {}), sitting: card.sitting,
        // A removed pin is logged with the spot and note it had, as the engine logs it (pinSave :1935).
        pin: body.pin, op: body.op, ...(changed ?? before ? { ...(((changed ?? before)!.x !== undefined) ? { x: (changed ?? before)!.x, y: (changed ?? before)!.y } : {}), text: (changed ?? before)!.text } : {}),
      } } },
    ]);
    return c.json(pinsFor(db, a.ownerId, boardId, a.voterId).find((x) => x.cardId === cardId)!, 200);
  });

  app.openapi(routes.votes, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'answers.read', row ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const no = hiddenBoardRefusal(db, a, row, c.req.valid('query'));
    if (no) return c.json(no, 403);
    return c.json({ votes: votesFor(db, a.ownerId, boardId, ownerVoter(db, a.ownerId)) }, 200);
  });

  app.openapi(routes.voteStream, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const query = c.req.valid('query');
    const { card } = query;
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'answers.read', row ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const no = hiddenBoardRefusal(db, a, row, query);
    if (no) return c.json(no, 403);
    const voter = ownerVoter(db, a.ownerId);
    const cardIds = votableCards(parseJson<J>(row.spec, {})).map((x) => x.id);
    if (card !== undefined && !cardIds.includes(card)) return c.json({ ok: false as const, error: 'no such card on this board' }, 404);
    return waitStream(c, deps, () => {
      const votes = votesFor(db, a.ownerId, boardId, voter).filter((x) => x.v !== '' && (card === undefined || x.cardId === card));
      const voted = new Set(votes.map((x) => x.cardId));
      return {
        items: votes.map((x) => ({ event: 'vote', id: `${x.cardId}:${x.seq}`, data: x })),
        done: card !== undefined ? voted.has(card) : cardIds.every((id) => voted.has(id)),
      };
    });
  });
}
