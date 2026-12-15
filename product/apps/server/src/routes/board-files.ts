// Agents upload board pictures and clips one file per request. Store each blob before recording its path, size and
// SHA-256 hash in an event. The board_files table tracks the latest upload per path. Published uploads take
// precedence over imported files at the same path (routes/files.ts).
//
// The CLI sends the board JSON after its files so cards can reference them immediately. A later build may omit a
// file without deleting its stored bytes.
//
// On upload, sweep at most once per minute for unpublished boards with no upload in the past hour. A system
// board.file.drop event removes the rows. Delete only blobs that no current row or other event references. Leave
// existing boards untouched.

import crypto from 'node:crypto';

import { BOARD_UPLOAD_MAX_AGE_MS, boardFileRefusal, boardFileRoutes, EVENT_PAYLOADS } from '@humanctl/api';
import { blobInUse, blobsNamedByEvents, commit, Statements, type DataFolder } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { getBoardRow } from '../reads/boards.ts';
import { write } from '../write.ts';

export function boardFileUrl(boardId: string, filePath: string): string {
  return `/api/boards/${encodeURIComponent(boardId)}/files/${filePath.split('/').map(encodeURIComponent).join('/')}`;
}

export interface SweepResult { dropped: { ownerId: string; boardId: string; host: string; files: number }[]; blobsRemoved: number }

/** Removes every host's uploads under a board id nobody has put whose newest upload is older than an hour. */
export function sweepAbandonedUploads(folder: DataFolder, now: number = Date.now()): SweepResult {
  const db = folder.db;
  const q = new Statements(db);
  const cutoff = new Date(now - BOARD_UPLOAD_MAX_AGE_MS).toISOString();
  const groups = q.all(`SELECT f.owner_id, f.board_id, f.host, COUNT(*) AS files, MAX(f.updated_at) AS last FROM board_files f
    WHERE NOT EXISTS (SELECT 1 FROM boards b WHERE b.owner_id = f.owner_id AND b.board_id = f.board_id)
    GROUP BY f.owner_id, f.board_id, f.host HAVING last < ?`, cutoff);
  const out: SweepResult = { dropped: [], blobsRemoved: 0 };
  const groupKey = (ownerId: string, boardId: unknown, host: unknown): string => `${ownerId}\n${String(boardId)}\n${String(host)}`;
  const droppedGroups = new Set<string>();
  const unnamed = new Set<string>();
  for (const g of groups) {
    const ownerId = String(g.owner_id); const boardId = String(g.board_id); const host = String(g.host); const files = Number(g.files);
    const shas = q.all('SELECT DISTINCT sha256 FROM board_files WHERE owner_id = ? AND board_id = ? AND host = ?', ownerId, boardId, host).map((r) => String(r.sha256));
    commit(db, [{
      type: 'board.file.drop', ownerId, actor: 'system', auth: 'system', source: 'api', idempotencyKey: null, origin: { host },
      payload: EVENT_PAYLOADS['board.file.drop'].parse({ boardId, host, files, reason: 'abandoned' }),
    }]);
    droppedGroups.add(groupKey(ownerId, boardId, host));
    for (const sha of shas) if (!blobInUse(db, sha)) unnamed.add(sha);
    out.dropped.push({ ownerId, boardId, host, files });
  }
  // No row names these; an event still may (an older artifact or board file version put over since). Those stay.
  const named = blobsNamedByEvents(db, unnamed, (ev) => ev.type === 'board.file.put' && droppedGroups.has(groupKey(ev.ownerId, ev.payload.boardId, ev.payload.host)));
  for (const sha of unnamed) if (!named.has(sha) && folder.blobs.remove(sha)) out.blobsRemoved += 1;
  return out;
}

export function boardFileRoutesOn(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  let lastSweep = 0;

  app.openapi(boardFileRoutes.boardFilePut, (c) => {
    const now = Date.now();
    if (now - lastSweep > 60_000) { lastSweep = now; sweepAbandonedUploads(deps.folder, now); }
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    // The board put's host rule (routes/boards.ts): only a token puts (policy.ts AGENT_ONLY), for its own host, and a
    // board already put by another host is not its.
    const d = can(a, 'board.put', a.kind === 'token' ? a.host : null);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (a.kind !== 'token') return c.json({ ok: false as const, error: 'only an agent token uploads board files' }, 403);
    const host = a.host;
    const prev = getBoardRow(db, a.ownerId, boardId);
    const prevHost = prev ? (typeof prev.host === 'string' ? prev.host : null) : undefined;
    if (prevHost !== undefined && prevHost !== host) return c.json({ ok: false as const, error: `board ${boardId} belongs to ${prevHost ?? 'no host'}; pick another id` }, 403);

    const { path: filePath, content } = c.req.valid('json');
    const buf = Buffer.from(content, 'base64');
    const q = new Statements(db);
    // Each host's uploads under a board id are its own; the page serves the board host's (files/lookup.ts boardFile).
    const load = q.get('SELECT COUNT(*) AS files, COALESCE(SUM(bytes), 0) AS bytes FROM board_files WHERE owner_id = ? AND board_id = ? AND host = ?', a.ownerId, boardId, host);
    const same = q.get('SELECT bytes, sha256, last_seq FROM board_files WHERE owner_id = ? AND board_id = ? AND host = ? AND path = ?', a.ownerId, boardId, host, filePath);
    const refusal = boardFileRefusal({ files: Number(load?.files ?? 0), bytes: Number(load?.bytes ?? 0), replacedBytes: same ? Number(same.bytes) : null, size: buf.length });
    if (refusal) return c.json({ ok: false as const, error: refusal }, refusal === 'the file is empty' ? 400 : 413);

    // The same bytes as the newest at this path write nothing, so a rebuild that changed three pictures adds three events.
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    if (same && same.sha256 === sha256) return c.json({ ok: true as const, boardId, path: filePath, bytes: buf.length, sha256, url: boardFileUrl(boardId, filePath), seq: Number(same.last_seq), deduped: true }, 200);
    const blob = deps.folder.blobs.putBytes(buf);
    const key = c.req.valid('header')['idempotency-key'];
    const [ev] = write(deps, a, 'api', [{
      type: 'board.file.put',
      idempotencyKey: key ? `board-file:${boardId}/${filePath}:${key}` : null,
      origin: { host },
      payload: { boardId, host, path: filePath, bytes: blob.bytes, sha256: blob.sha256 },
    }]);
    return c.json({ ok: true as const, boardId, path: filePath, bytes: blob.bytes, sha256: blob.sha256, url: boardFileUrl(boardId, filePath), seq: ev!.seq, deduped: ev!.deduped }, 200);
  });
}
