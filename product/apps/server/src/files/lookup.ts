// Where a file's bytes are: every file of an imported store sits in the data folder's blob store, listed in
// import_files by its path inside that store (artifacts/<host>/<workspace>/<id>/<file>, decks/<board>/files/<file>,
// voice/<id>.<ext>). A lookup is always for one owner, so another owner's file is never found.

import { Statements, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

export interface StoredFile { sha256: string; bytes: number; name: string }

/** A path segment as the address gave it: decoded, and nothing that could step out of its folder. */
export function safeSegments(raw: string): string[] | null {
  if (!raw) return null;
  const out: string[] = [];
  for (const part of raw.split('/')) {
    let p: string;
    try { p = decodeURIComponent(part); } catch { return null; }
    if (!p || p === '.' || p === '..' || /[/\\\0]/.test(p) || p.length > 200) return null;
    out.push(p);
  }
  return out.length > 32 ? null : out;
}

/** The newest copy of a file by its path inside the imported store. */
export function storeFile(db: DatabaseSync, ownerId: string, storePath: string): StoredFile | null {
  const r = new Statements(db).get('SELECT sha256, bytes FROM import_files WHERE owner_id = ? AND path = ? ORDER BY created_at DESC LIMIT 1', ownerId, storePath);
  return r ? { sha256: String(r.sha256), bytes: Number(r.bytes), name: storePath.slice(storePath.lastIndexOf('/') + 1) } : null;
}

/**
 * A board's uploaded file (routes/board-files.ts) from the board's own host: files another host put under the same
 * id before this board took it are never shown on it.
 */
export function boardFile(db: DatabaseSync, ownerId: string, boardId: string, boardHost: string | null, filePath: string): StoredFile | null {
  if (boardHost === null) return null;
  // Use the live_sha256 from the last board put so a partially uploaded build cannot change the visible file.
  const r = new Statements(db).get('SELECT live_sha256, live_bytes FROM board_files WHERE owner_id = ? AND board_id = ? AND host = ? AND path = ?', ownerId, boardId, boardHost, filePath);
  if (!r || typeof r.live_sha256 !== 'string') return null;
  return { sha256: r.live_sha256, bytes: Number(r.live_bytes), name: filePath.slice(filePath.lastIndexOf('/') + 1) };
}

export function artifactRow(db: DatabaseSync, ownerId: string, host: string, workspace: string, id: string): Row | undefined {
  return new Statements(db).get('SELECT artifact_id, entry, render_type, title, origin, host, body_sha256, body_bytes FROM artifacts WHERE owner_id = ? AND host = ? AND workspace = ? AND artifact_id = ?', ownerId, host, workspace, id);
}

/** A voice clip by its id, and the host of the item whose reply carries it (a token reads only its own host's). */
export function voiceFile(db: DatabaseSync, ownerId: string, id: string): { file: StoredFile; host: string | null; itemKey: string | null } | null {
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  const q = new Statements(db);
  const reply = q.get(`SELECT item_key, voice FROM replies WHERE owner_id = ? AND json_extract(voice, '$.id') = ? LIMIT 1`, ownerId, id);
  const host = reply ? (/^[a-z]+:([^/]+)\//.exec(String(reply.item_key))?.[1] ?? null) : null;
  const itemKey = reply ? String(reply.item_key) : null;
  const r = q.get(`SELECT path, sha256, bytes FROM import_files WHERE owner_id = ? AND path LIKE ? ORDER BY created_at DESC LIMIT 1`, ownerId, `voice/${id}.%`);
  if (r) {
    const p = String(r.path);
    return { file: { sha256: String(r.sha256), bytes: Number(r.bytes), name: p.slice(p.lastIndexOf('/') + 1) }, host, itemKey };
  }
  // A clip recorded on this server: its reply names the blob (routes/voice.ts).
  const v = reply ? (JSON.parse(String(reply.voice)) as Record<string, unknown>) : null;
  if (!v || typeof v.sha256 !== 'string' || typeof v.ext !== 'string') return null;
  return { file: { sha256: v.sha256, bytes: Number(v.bytes), name: `${id}.${v.ext}` }, host, itemKey };
}
