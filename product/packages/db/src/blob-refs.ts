// What names a blob. Every writer of the blob store records the sha256 it got back in one of these places, so a
// blob none of them names is bytes nobody can reach:
//
//   import (import/run.ts)                 import_files.sha256
//   an upload a post shows (artifacts.ts)   artifacts.body_sha256
//   a board's file (board-files.ts)         board_files.sha256
//   a voice reply (voice.ts)                replies.voice $.sha256
//   a talk-track piece (talk.ts)            the talk.piece event's payload $.audio.sha256 (it has no table)
//
// test/blob-refs.test.ts fails when the code gains a writer this list does not name.
//
// Those are current rows. An older version (an artifact or a board file put again with other bytes) is named only by
// its event, so blobsNamedByEvents reads the log too: a blob any event names is never deleted.

import type { DatabaseSync } from 'node:sqlite';

import { Statements } from './sql.ts';

export const BLOB_WRITERS = ['packages/db/src/import/run.ts', 'apps/server/src/routes/artifacts.ts', 'apps/server/src/routes/board-files.ts', 'apps/server/src/routes/voice.ts', 'apps/server/src/routes/talk.ts'] as const;

/** Whether anything in the data folder, for any owner, names this blob. */
export function blobInUse(db: DatabaseSync, sha256: string): boolean {
  const q = new Statements(db);
  return !!(
    q.get('SELECT 1 FROM import_files WHERE sha256 = ? LIMIT 1', sha256)
    || q.get('SELECT 1 FROM artifacts WHERE body_sha256 = ? LIMIT 1', sha256)
    // Keep both the latest upload and the version served until the next board put names the new file.
    || q.get('SELECT 1 FROM board_files WHERE sha256 = ? OR live_sha256 = ? LIMIT 1', sha256, sha256)
    || q.get(`SELECT 1 FROM replies WHERE voice IS NOT NULL AND json_extract(voice, '$.sha256') = ? LIMIT 1`, sha256)
    || q.get(`SELECT 1 FROM events WHERE type = 'talk.piece' AND json_extract(payload, '$.audio.sha256') = ? LIMIT 1`, sha256)
  );
}

/**
 * Which of `shas` some event names, in one pass over the log (every event, any type: a 64-hex string in its payload).
 * `skip` leaves out events whose naming does not count: the uploads being removed, which their drop event retires.
 */
export function blobsNamedByEvents(db: DatabaseSync, shas: ReadonlySet<string>, skip: (ev: { ownerId: string; type: string; payload: Record<string, unknown> }) => boolean): Set<string> {
  const found = new Set<string>();
  if (!shas.size) return found;
  const HEX = /[0-9a-f]{64}/g;
  for (const r of db.prepare('SELECT owner_id, type, payload FROM events').iterate()) {
    const text = String(r.payload);
    const hits = (text.match(HEX) ?? []).filter((h) => shas.has(h));
    if (!hits.length) continue;
    if (skip({ ownerId: String(r.owner_id), type: String(r.type), payload: JSON.parse(text) as Record<string, unknown> })) continue;
    for (const h of hits) found.add(h);
    if (found.size === shas.size) break;
  }
  return found;
}
