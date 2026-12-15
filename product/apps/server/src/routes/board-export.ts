// GET /api/boards/<board>/export builds the documents consumed by the reaction-board skill's read_votes.py. Export
// the owner's votes, notes and pins under snap/<voter> and the log under log/<id>. Each document includes its id,
// path, data and update time.
// Generate a page with the board JSON in <script id="board-data"> so the reader can recover card numbers without a
// stored build. Include the talk track from talk.piece events (routes/talk.ts).

import { exportPage, routes } from '@humanctl/api';
import { parseJson, Statements, type Row } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { hiddenBoardRefusal } from '../reads/board-access.ts';
import { getBoardRow, ownerVoter } from '../reads/boards.ts';

type Doc = { id: string; path: string; data: Record<string, unknown>; updateTime: string };

export function boardExportRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  app.openapi(routes.boardExport, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'board.read', row ? (typeof row.host === 'string' ? row.host : null) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    // Use the board read's visibility check so a host's token can export its own hidden boards.
    const no = hiddenBoardRefusal(db, a, row, c.req.valid('query'));
    if (no) return c.json(no, 403);
    const q = new Statements(db);
    const voter = ownerVoter(db, a.ownerId);
    const docs: Doc[] = [];
    const doc = (path: string, r: Row, time: unknown): Doc => ({ id: path.slice(path.lastIndexOf('/') + 1), path, data: parseJson<Record<string, unknown>>(r.data, {}), updateTime: String(time) });
    if (voter) {
      for (const r of q.all('SELECT card_id, data, updated_at FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? ORDER BY card_id', a.ownerId, boardId, voter)) docs.push(doc(`snap/${voter}/votes/${String(r.card_id)}`, r, r.updated_at));
      for (const r of q.all('SELECT card_id, data, updated_at FROM board_notes WHERE owner_id = ? AND board_id = ? AND voter_id = ? ORDER BY card_id', a.ownerId, boardId, voter)) docs.push(doc(`snap/${voter}/notes/${String(r.card_id)}`, r, r.updated_at));
      for (const r of q.all('SELECT card_id, data, updated_at FROM pins WHERE owner_id = ? AND board_id = ? AND voter_id = ? ORDER BY card_id', a.ownerId, boardId, voter)) docs.push(doc(`snap/${voter}/pins/${String(r.card_id)}`, r, r.updated_at));
      for (const r of q.all('SELECT log_id, data, created_at FROM board_log WHERE owner_id = ? AND board_id = ? AND voter_id = ? ORDER BY created_at, log_id', a.ownerId, boardId, voter)) docs.push(doc(`log/${String(r.log_id)}`, r, r.created_at));
    }
    const talk = voter ? q.all(`SELECT payload FROM events WHERE owner_id = ? AND type = 'talk.piece' AND json_extract(payload, '$.boardId') = ? AND json_extract(payload, '$.voterId') = ? ORDER BY seq`, a.ownerId, boardId, voter)
      .map((e) => parseJson<Record<string, unknown>>(e.payload, {}))
      .map((p) => ({ id: String(p.pieceId), start_time: String(p.startTime), seconds: Number(p.seconds ?? 0), segments: Array.isArray(p.segments) ? p.segments as { start: number; end: number; text: string; card?: string }[] : [] })) : [];
    const spec = parseJson<Record<string, unknown>>(row.spec, {});
    return c.json({
      ok: true as const,
      board: { id: boardId, title: String(row.title), cards: Number(row.cards), host: typeof row.host === 'string' ? row.host : null, updatedAt: String(row.updated_at) },
      page: exportPage(String(row.title), spec),
      docs,
      voters: voter && docs.some((x) => x.path.startsWith('snap/')) ? [voter] : [],
      talk,
    }, 200);
  });
}
