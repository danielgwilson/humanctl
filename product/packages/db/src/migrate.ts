// Upgrade the schema one version at a time. New projections can start empty when the corresponding
// events first appear in the same version. test/migrate.test.ts compares upgraded files with schema.sql.

import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { foldNote } from './project-boards.ts';
import { Statements } from './sql.ts';

export const MIGRATIONS: Record<number, string> = {
  // 2: a board's uploaded files (POST /api/boards/<board>/files, the board.file.put event).
  2: `CREATE TABLE board_files (
  owner_id    TEXT NOT NULL,
  board_id    TEXT NOT NULL,
  host        TEXT NOT NULL,                       -- the uploading token's host; the page serves the board host's files only
  path        TEXT NOT NULL,                       -- as the board JSON names it: img/a1.jpg
  sha256      TEXT NOT NULL,                       -- the blob
  bytes       INTEGER NOT NULL,
  updated_at  TEXT NOT NULL,
  last_seq    INTEGER NOT NULL,
  PRIMARY KEY (owner_id, board_id, host, path)
) STRICT;`,
  // 3: who set each Hidden mark and rule, so an agent cannot undo a hide the person set. A nullable column: no table
  // rebuilt, no row rewritten but its set_by, filled from the newest hide.set event for it by that event's auth (a token
  // is the agent's; the page is the person's). A row with no such event, or an imported or system one, stays NULL,
  // read as the person's.
  3: `ALTER TABLE hidden ADD COLUMN set_by TEXT CHECK (set_by IS NULL OR set_by IN ('person', 'agent'));
UPDATE hidden SET set_by = (SELECT CASE e.auth WHEN 'token' THEN 'agent' WHEN 'proxy' THEN 'person' WHEN 'better-auth' THEN 'person' END
  FROM events e WHERE e.owner_id = hidden.owner_id AND e.type = 'hide.set' AND json_extract(e.payload, '$.scope') = hidden.scope
  AND json_extract(e.payload, '$.key') = hidden.key ORDER BY e.seq DESC LIMIT 1);`,
  // Version 4 tracks the live version of each board file in two nullable columns. A board put makes an
  // upload visible. Keep serving all previously uploaded files.
  4: `ALTER TABLE board_files ADD COLUMN live_sha256 TEXT;
ALTER TABLE board_files ADD COLUMN live_bytes INTEGER;
UPDATE board_files SET live_sha256 = sha256, live_bytes = bytes;`,
  // Version 5 projects Archive, Not interested and Read events into item_states. The read_since setting
  // records the migration time so older items count as read.
  5: `CREATE TABLE item_states (
  owner_id           TEXT NOT NULL,
  item_key           TEXT NOT NULL,
  archived_at        TEXT,
  archived_via       TEXT CHECK (archived_via IS NULL OR archived_via IN ('archive', 'not_interested')),
  not_interested_at  TEXT,
  read               INTEGER CHECK (read IS NULL OR read IN (0, 1)),
  read_at            TEXT,
  PRIMARY KEY (owner_id, item_key)
) STRICT;
INSERT INTO settings (key, value, updated_at) VALUES ('read_since', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT (key) DO NOTHING;`,
  // Version 6 projects board.cover.set events into the selected cover for each Taste tile.
  6: `CREATE TABLE board_covers (
  owner_id  TEXT NOT NULL,
  board_id  TEXT NOT NULL,
  card_id   TEXT NOT NULL,                         -- the card whose picture is the tile; a card the board drops later is passed over
  set_at    TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;`,
  // Version 7 projects board.group.set events into the first board ID for each group. Existing boards stay ungrouped.
  7: `CREATE TABLE board_groups (
  owner_id        TEXT NOT NULL,
  board_id        TEXT NOT NULL,
  first_board_id  TEXT NOT NULL,
  set_at          TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;`,
  // Version 8 projects board.meta.set events into archive status, tags and project. Boards without a row
  // remain active with no tags or explicit project.
  8: `CREATE TABLE board_marks (
  owner_id     TEXT NOT NULL,
  board_id     TEXT NOT NULL,
  archived_at  TEXT,                               -- set while the board is archived: off every Taste list and count, still searchable
  tags         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),   -- ["hero", "icons"], lower case, no #
  project      TEXT,                               -- what was set, never derived; null shows origin.project, else origin.repo
  set_at       TEXT NOT NULL,
  PRIMARY KEY (owner_id, board_id)
) STRICT;`,
  // Version 9 converts card notes to top-level comments in DATA_STEPS without changing the tables.
  9: '',
  // Version 10 rebuilds asks in DATA_STEPS to check allowed statuses and their corresponding close values.
  // SQLite requires a table rebuild to add these constraints.
  10: '',
  // Version 11 rebuilds item_states in DATA_STEPS to add row constraints.
  11: '',
};

/** The item_states table of version 11 on, as schema.sql has it (test/item-states.test.ts checks they match). */
export const ITEM_STATES_SQL = `CREATE TABLE item_states (
  owner_id           TEXT NOT NULL,
  item_key           TEXT NOT NULL,
  archived_at        TEXT,
  archived_via       TEXT CHECK (archived_via IS NULL OR archived_via IN ('archive', 'not_interested')),
  not_interested_at  TEXT,
  read               INTEGER CHECK (read IS NULL OR read IN (0, 1)),
  read_at            TEXT,
  PRIMARY KEY (owner_id, item_key),
  CHECK ((archived_via IS NULL) = (archived_at IS NULL)),          -- archived_via says why, so it is set exactly while archived
  CHECK (not_interested_at IS NULL OR archived_at IS NOT NULL),    -- Not interested always archives
  CHECK (read_at IS NULL OR read IS 1),                            -- a time only while read
  CHECK (read IS NOT 1 OR read_at IS NOT NULL)                     -- read always has its first time
) STRICT;`;


/**
 * Steps that move rows. 9: each non-empty board_notes row is added to the same voter's pins list for the card as a
 * top-level comment (no x and y) with the note's text and time, so the author is the voter who wrote the note. A note
 * is not deleted: board_notes stays as it was. The comment is marked in the pins document (data.fromNote), so a second
 * run adds nothing (test/comments.test.ts).
 */
const SCHEMA_FILE = path.join(import.meta.dirname, '..', 'schema.sql');

/**
 * Step 10, in the order that keeps what an ask said: (1) a row with a close time keeps it, and takes a close status of
 * the closed set (an older store wrote free text; it becomes 'closed') as its status; (2) a status that is a close status
 * or outside the set, with no close time, closes at updated_at (outside the set: as 'closed'); (3) a close status with no close time is cleared; (4) an open row that holds an answer is answered; open, blocked and answered stay. Then asks is rebuilt from schema.sql with the CHECKs and
 * the rows copied across. Posts: an answered post made unread by an earlier build is Seen again, at its answer's time
 * (waits.ts: an answered post does not wait).
 */
function rebuildAsks(db: DatabaseSync): void {
  const closeSet = `('withdrawn', 'expired', 'closed', 'deleted')`;
  db.exec(`UPDATE asks SET close_status = CASE WHEN close_status IN ${closeSet} THEN close_status WHEN status IN ${closeSet} THEN status ELSE 'closed' END
             WHERE closed_at IS NOT NULL;
           UPDATE asks SET closed_at = updated_at, close_status = status WHERE closed_at IS NULL AND status IN ${closeSet};
           UPDATE asks SET closed_at = updated_at, close_status = 'closed' WHERE closed_at IS NULL AND status NOT IN ('open', 'answered', 'blocked');
           UPDATE asks SET close_status = NULL WHERE closed_at IS NULL;
           UPDATE asks SET status = close_status WHERE closed_at IS NOT NULL;
           UPDATE asks SET status = CASE WHEN answer_id IS NOT NULL THEN 'answered' ELSE status END WHERE closed_at IS NULL;`);
  const ddl = /CREATE TABLE asks \([\s\S]*?\n\) STRICT;/.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'))?.[0];
  if (!ddl) throw new Error('schema.sql has no asks table');
  db.exec('ALTER TABLE asks RENAME TO asks_before_10');
  db.exec(ddl);
  db.exec('INSERT INTO asks SELECT * FROM asks_before_10');
  db.exec('DROP TABLE asks_before_10');
  db.exec(`UPDATE posts SET acked_at = (SELECT a.answered_at FROM answers a WHERE a.owner_id = posts.owner_id AND a.ask_key = posts.item_key AND a.outcome = 'held')
             WHERE kind = 'post' AND acked_at IS NULL AND superseded_at IS NULL
             AND EXISTS (SELECT 1 FROM answers a WHERE a.owner_id = posts.owner_id AND a.ask_key = posts.item_key AND a.outcome = 'held')`);
}

export const DATA_STEPS: Record<number, (db: DatabaseSync) => void> = {
  10: rebuildAsks,
  9: (db) => {
    const q = new Statements(db);
    for (const r of q.all(`SELECT owner_id, board_id, voter_id, card_id, text, t, updated_at, doc_v FROM board_notes WHERE trim(text) <> '' ORDER BY owner_id, board_id, card_id, voter_id`)) {
      const at = String(r.updated_at);
      foldNote(q, String(r.owner_id), r.board_id, r.voter_id, r.card_id, String(r.text), typeof r.t === 'string' ? r.t : at, at, Number(r.doc_v));
    }
  },
  // 11: rows from before the CHECKs are made lawful first, then copied into the new table. Archived without a reason
  // gets via 'archive'; a reason or Not interested time without an archive gets an archive made by Not interested at that
  // time; a read time on an item not read is dropped; a read item with no time gets read_since.
  11: (db) => {
    db.exec(`UPDATE item_states SET archived_at = not_interested_at, archived_via = 'not_interested' WHERE archived_at IS NULL AND not_interested_at IS NOT NULL;
UPDATE item_states SET archived_via = NULL WHERE archived_at IS NULL;
UPDATE item_states SET archived_via = 'archive' WHERE archived_at IS NOT NULL AND archived_via IS NULL;
UPDATE item_states SET read_at = NULL WHERE read_at IS NOT NULL AND read IS NOT 1;
UPDATE item_states SET read_at = COALESCE((SELECT value FROM settings WHERE key = 'read_since'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  WHERE read = 1 AND read_at IS NULL;
ALTER TABLE item_states RENAME TO item_states_old;
${ITEM_STATES_SQL}
INSERT INTO item_states SELECT owner_id, item_key, archived_at, archived_via, not_interested_at, read, read_at FROM item_states_old;
DROP TABLE item_states_old;`);
  },
};

export function schemaVersion(db: DatabaseSync): number {
  return Number(db.prepare('PRAGMA user_version').get()?.user_version);
}

/**
 * Brings a file from an older version up to `to`, every step in one transaction: on any error nothing is changed
 * and the error is thrown. The version is read again after the write lock is taken, so a second process opening the
 * same file at the same moment (the server starting while a backup or a token command opens it) finds the steps
 * already applied and changes nothing. Returns the versions it applied.
 */
export function migrate(db: DatabaseSync, to: number): number[] {
  if (schemaVersion(db) >= to) return [];
  const done: number[] = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    const from = schemaVersion(db);
    for (let v = from; v >= 1 && v < to && MIGRATIONS[v + 1] !== undefined; v += 1) {
      db.exec(MIGRATIONS[v + 1]!);
      DATA_STEPS[v + 1]?.(db);
      done.push(v + 1);
    }
    if (done.length) db.exec(`PRAGMA user_version = ${done[done.length - 1]}`);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return done;
}
