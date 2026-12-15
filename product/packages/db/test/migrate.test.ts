// Upgrading a version 1 file should preserve its data and produce the same schema as a new file.
// Cover board files, visibility, feed state and constraints, covers, groups, archive status, tags and project.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { commit, install, openDatabase, reproject, SCHEMA_VERSION, schemaSql, type NewEvent } from '../src/index.ts';
import { ITEM_STATES_SQL, MIGRATIONS, schemaVersion } from '../src/migrate.ts';
import { tempDir } from './fixture.ts';

const tableSql = (db: DatabaseSync, name: string): string | null => {
  const r = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name);
  return r ? String(r.sql).replace(/\s+/g, ' ') : null;
};

/** schema.sql with item_states as step 5 made it: step 11 rebuilds the table in a data step and has no text of its own. */
const schemaV9 = (): string => schemaSql().replace(ITEM_STATES_SQL, ITEM_STATES_SQL.replace(/,(\n {2}CHECK[^\n]*)+/g, ''));

/** A version 1 file: today's schema without what the steps after 1 add. */
function versionOne(file: string): void {
  let sql = schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 1;');
  for (const step of Object.values(MIGRATIONS)) {
    expect(sql).toContain(step);
    sql = sql.replace(step, '');
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(sql);
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('proxy_email_header', '"x-humanctl-email"', '2026-12-01T00:00:00Z')`).run();
  db.close();
}

/** Every row of every table but the ones a migration adds, as one hash per table. */
function contents(db: DatabaseSync): Record<string, string> {
  // What later steps add, which a version 1 file has not: board_files (step 2), item_states and the read_since setting
  // (step 5), board_covers (step 6), board_groups (step 7), board_marks (step 8). Every other row must match.
  // Step 9 folds each note into its card's pins (test/comments.test.ts), so pins differs by design.
  const added = new Set(['board_files', 'item_states', 'board_covers', 'board_groups', 'board_marks', 'pins']);
  const out: Record<string, string> = {};
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY name`).all().map((r) => String(r.name));
  for (const t of tables) {
    // The search index's shadow tables hold segments, which a delete and insert of the same words changes.
    if (added.has(t) || t.startsWith('board_text_')) continue;
    const rows = db.prepare(`SELECT * FROM "${t}"`).all().filter((r) => !(t === 'settings' && r.key === 'read_since')).map((r) => JSON.stringify(r)).sort();
    out[t] = crypto.createHash('sha256').update(rows.join('\n')).digest('hex').slice(0, 16) + `:${rows.length}`;
  }
  return out;
}

/** A version 1 file holding a board with a vote and a note, written by the projector as a version 1 build would. */
function versionOneWithBoard(file: string): void {
  versionOne(file);
  const db = new DatabaseSync(file);
  const u = install(db, { email: 'owner@example.test', name: 'Robin', voterId: 'robin' });
  const ev = (type: string, payload: Record<string, unknown>, actor: NewEvent['actor'] = 'token:tok_a', auth: NewEvent['auth'] = 'token'): NewEvent =>
    ({ type, ownerId: u.userId, actor, auth, source: 'api', origin: { host: 'mac' }, payload });
  const spec = { meta: { title: 'Kept' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }] }] }] };
  // This build's projector marks a put's files live in board_files (step 4), which a version 1 file has not: the table
  // stands in for the put and goes again, so the file stays a version 1 file with a board in it.
  db.exec('CREATE TABLE board_files (owner_id TEXT, board_id TEXT, host TEXT, path TEXT, sha256 TEXT, bytes INTEGER, updated_at TEXT, last_seq INTEGER, live_sha256 TEXT, live_bytes INTEGER)');
  commit(db, [ev('board.put', { boardId: 'kept', title: 'Kept', origin: { host: 'mac' }, cards: 2, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10, spec })]);
  db.exec('DROP TABLE board_files');
  commit(db, [
    ev('vote.set', { boardId: 'kept', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'love', t: '2026-12-01T00:00:00Z', prev: '' } }, `user:${u.userId}`, 'proxy'),
    ev('board_note.set', { boardId: 'kept', voterId: 'robin', cardId: 'c2', op: 'set', data: { text: 'the second one, but darker', t: '2026-12-01T00:00:01Z' } }, `user:${u.userId}`, 'proxy'),
  ]);
  expect(db.prepare('SELECT COUNT(*) AS n FROM votes').get()?.n).toBe(1);
  expect(db.prepare('SELECT COUNT(*) AS n FROM board_notes').get()?.n).toBe(1);
  db.close();
}

describe('schema migration', () => {
  it('keeps every row of a version 1 file with votes and notes', () => {
    const file = path.join(tempDir('mig'), 'board.sqlite');
    versionOneWithBoard(file);
    const raw = new DatabaseSync(file);
    const before = contents(raw);
    raw.close();
    const db = openDatabase(file);
    expect(contents(db)).toEqual(before);
    expect(db.prepare(`SELECT json_extract(data, '$.v') AS v FROM votes WHERE card_id = 'c1'`).get()?.v).toBe('love');
    expect(db.prepare(`SELECT json_extract(data, '$.text') AS t FROM board_notes WHERE card_id = 'c2'`).get()?.t).toBe('the second one, but darker');
    db.close();
  });

  it('migrates once when many processes open the same version 1 file at the same moment', async () => {
    const file = path.join(tempDir('mig'), 'race.sqlite');
    versionOneWithBoard(file);
    const raw = new DatabaseSync(file);
    const before = contents(raw);
    raw.close();
    const src = path.join(import.meta.dirname, '..', 'src', 'index.ts');
    const go = `${file}.go`;
    // Each process loads the code, says ready, and opens the file only once every process is ready, so the opens
    // land within a millisecond or two of each other.
    const code = `import fs from 'node:fs'; import { openDatabase } from ${JSON.stringify(src)};
      process.stdout.write('ready\\n'); while (!fs.existsSync(${JSON.stringify(go)})) await new Promise((r) => setTimeout(r, 1));
      openDatabase(${JSON.stringify(file)}).close();`;
    let ready = 0;
    let release: () => void = () => {};
    const allReady = new Promise<void>((r) => { release = r; });
    const runs = Promise.all(Array.from({ length: 16 }, () => new Promise<{ code: number | null; err: string }>((resolve) => {
      const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code]);
      let err = '';
      p.stdout.on('data', () => { ready += 1; if (ready === 16) release(); });
      p.stderr.on('data', (b: Buffer) => { err += b.toString(); });
      p.on('exit', (c) => resolve({ code: c, err }));
    })));
    await allReady;
    fs.writeFileSync(go, '');
    const done = await runs;
    expect(done.filter((r) => r.code !== 0).map((r) => r.err.split('\n').filter((l) => /Error/.test(l))[0])).toEqual([]);
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(contents(db)).toEqual(before);
    db.close();
  }, 60_000);

  it('changes nothing when a step fails, and says so', () => {
    const file = path.join(tempDir('mig'), 'clash.sqlite');
    versionOne(file);
    const raw = new DatabaseSync(file);
    raw.exec('CREATE TABLE board_files (someone_elses TEXT)');
    raw.prepare(`INSERT INTO board_files VALUES ('keep me')`).run();
    raw.close();
    expect(() => openDatabase(file)).toThrow(/board_files already exists/);
    const after = new DatabaseSync(file);
    expect(schemaVersion(after)).toBe(1);
    expect(after.prepare('SELECT someone_elses AS v FROM board_files').get()?.v).toBe('keep me');
    after.close();
  });

  it('opens a version 1 file at the current version, keeps its rows, and matches a new file', () => {
    const dir = tempDir('mig');
    const old = path.join(dir, 'old.sqlite');
    versionOne(old);
    const before = new DatabaseSync(old);
    expect(schemaVersion(before)).toBe(1);
    expect(tableSql(before, 'board_files')).toBeNull();
    before.close();

    const db = openDatabase(old);
    expect(SCHEMA_VERSION).toBe(11);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(db.prepare(`SELECT value FROM settings WHERE key = 'proxy_email_header'`).get()?.value).toBe('"x-humanctl-email"');
    const fresh = openDatabase(path.join(dir, 'new.sqlite'));
    expect(tableSql(db, 'board_files')).toBe(tableSql(fresh, 'board_files'));
    db.close(); fresh.close();
    // Opening again changes nothing.
    const again = openDatabase(old);
    expect(schemaVersion(again)).toBe(SCHEMA_VERSION);
    again.close();
  });

  it('refuses a file newer than this build, and changes nothing', () => {
    const file = path.join(tempDir('mig'), 'future.sqlite');
    const db = new DatabaseSync(file);
    db.exec(schemaSql());
    db.exec('PRAGMA user_version = 12');
    db.close();
    const size = fs.statSync(file).size;
    expect(() => openDatabase(file)).toThrow(new RegExp(`schema version 12; this build reads version ${SCHEMA_VERSION}`));
    expect(fs.statSync(file).size).toBe(size);
  });

  it('opens a version 2 file with hides at the current version: set_by from each hide.set event\'s auth, every hide kept', () => {
    const dir = tempDir('mig3');
    const file = path.join(dir, 'v2.sqlite');
    const step = MIGRATIONS[3]!;
    expect(schemaSql()).toContain(step);
    const v2 = new DatabaseSync(file);
    v2.exec('PRAGMA journal_mode = WAL');
    v2.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 2;').replace(step, '').replace(MIGRATIONS[4]!, '').replace(MIGRATIONS[5]!, '').replace(MIGRATIONS[6]!, '').replace(MIGRATIONS[7]!, '').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const ev = v2.prepare(`INSERT INTO events (seq, id, type, version, owner_id, actor, auth, source, origin, created_at, payload) VALUES (?, ?, 'hide.set', 1, 'u1', ?, ?, ?, NULL, '2026-12-01T00:00:00Z', ?)`);
    ev.run(1, 'ev_1', 'token:tok_a', 'token', 'api', JSON.stringify({ scope: 'item', key: 'post:mac/w/p1', hidden: true }));
    ev.run(2, 'ev_2', 'user:u1', 'proxy', 'page', JSON.stringify({ scope: 'board', key: 'b1', hidden: true }));
    ev.run(3, 'ev_3', 'machine:mac', 'legacy', 'import:hub-log', JSON.stringify({ scope: 'source', key: 'harness=|repo=kiln|host=mac', match: { repo: 'kiln', host: 'mac' }, hidden: true }));
    ev.run(4, 'ev_4', 'user:u1', 'proxy', 'page', JSON.stringify({ scope: 'item', key: 'post:mac/w/p2', hidden: true }));
    ev.run(5, 'ev_5', 'token:tok_a', 'token', 'api', JSON.stringify({ scope: 'item', key: 'post:mac/w/p2', hidden: true }));
    const mark = v2.prepare(`INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES ('u1', ?, ?, ?, ?, '2026-12-01T00:00:00Z')`);
    mark.run('item', 'post:mac/w/p1', null, 1);
    mark.run('board', 'b1', null, 1);
    mark.run('source', 'harness=|repo=kiln|host=mac', JSON.stringify({ repo: 'kiln', host: 'mac' }), 1);
    mark.run('item', 'post:mac/w/p2', null, 1);
    mark.run('item', 'post:mac/w/p3', null, 1); // hidden by a post.put's hidden flag: no hide.set event
    mark.run('item', 'post:mac/w/p4', null, 0); // a shown mark
    const rows = (db: DatabaseSync) => db.prepare('SELECT owner_id, scope, key, match, hidden, set_at FROM hidden ORDER BY scope, key').all();
    const before = rows(v2);
    v2.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    // No row lost, none changed but its set_by: every hide still hides, the shown mark still shows.
    expect(rows(db)).toEqual(before);
    expect(db.prepare('SELECT key, set_by FROM hidden ORDER BY scope, key').all()).toEqual([
      { key: 'b1', set_by: 'person' },
      { key: 'post:mac/w/p1', set_by: 'agent' },
      { key: 'post:mac/w/p2', set_by: 'agent' }, // the newest event for it is the token's
      { key: 'post:mac/w/p3', set_by: null }, // No hide.set event, so treat this as a user mark.
      { key: 'post:mac/w/p4', set_by: null },
      { key: 'harness=|repo=kiln|host=mac', set_by: null }, // Legacy imports with an unknown source count as user marks.
    ]);
    db.close();
  });

  it('opens a version 3 file with board files at the current version: every file it served it still serves', () => {
    const file = path.join(tempDir('mig4'), 'v3.sqlite');
    const step = MIGRATIONS[4]!;
    expect(schemaSql()).toContain(step);
    const v3 = new DatabaseSync(file);
    v3.exec('PRAGMA journal_mode = WAL');
    v3.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 3;').replace(step, '').replace(MIGRATIONS[5]!, '').replace(MIGRATIONS[6]!, '').replace(MIGRATIONS[7]!, '').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const put = v3.prepare(`INSERT INTO board_files (owner_id, board_id, host, path, sha256, bytes, updated_at, last_seq) VALUES ('u1', ?, 'mac', ?, ?, ?, '2026-12-01T00:00:00Z', ?)`);
    put.run('b1', 'img/a.png', 'a'.repeat(64), 70, 1);
    put.run('b1', 'index.html', 'b'.repeat(64), 900, 2);
    put.run('b2', 'img/c.png', 'c'.repeat(64), 12, 3);
    const rows = (db: DatabaseSync) => db.prepare('SELECT owner_id, board_id, host, path, sha256, bytes, updated_at, last_seq FROM board_files ORDER BY board_id, path').all();
    const before = rows(v3);
    v3.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(rows(db)).toEqual(before);
    expect(db.prepare('SELECT path, live_sha256, live_bytes FROM board_files ORDER BY board_id, path').all()).toEqual([
      { path: 'img/a.png', live_sha256: 'a'.repeat(64), live_bytes: 70 },
      { path: 'index.html', live_sha256: 'b'.repeat(64), live_bytes: 900 },
      { path: 'img/c.png', live_sha256: 'c'.repeat(64), live_bytes: 12 },
    ]);
    db.close();
  });

  it('serves files from legacy board puts without `named` after migration and rebuild', () => {
    const file = path.join(tempDir('mig4r'), 'v3.sqlite');
    const step = MIGRATIONS[4]!;
    const v3 = new DatabaseSync(file);
    v3.exec('PRAGMA journal_mode = WAL');
    v3.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 3;').replace(step, '').replace(MIGRATIONS[5]!, '').replace(MIGRATIONS[6]!, '').replace(MIGRATIONS[7]!, '').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const sha = 'a'.repeat(64);
    const ev = v3.prepare(`INSERT INTO events (seq, id, type, version, owner_id, actor, auth, source, origin, created_at, payload) VALUES (?, ?, ?, 1, 'u1', 'token:tok_a', 'token', 'api', ?, '2026-12-01T00:00:00Z', ?)`);
    ev.run(1, 'ev_1', 'board.file.put', null, JSON.stringify({ boardId: 'b1', host: 'mac', path: 'img/a.png', bytes: 70, sha256: sha }));
    ev.run(2, 'ev_2', 'board.put', JSON.stringify({ host: 'mac' }), JSON.stringify({
      boardId: 'b1', title: 'B1', origin: { host: 'mac' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10,
      spec: { meta: { title: 'B1' }, sections: [{ families: [{ items: [{ id: 'c1', file: 'img/a.png' }] }] }] },
    }));
    // The projection as a version 3 server wrote it: the upload's row (no live columns yet).
    v3.prepare(`INSERT INTO board_files (owner_id, board_id, host, path, sha256, bytes, updated_at, last_seq) VALUES ('u1', 'b1', 'mac', 'img/a.png', ?, 70, '2026-12-01T00:00:00Z', 1)`).run(sha);
    v3.close();
    const db = openDatabase(file);
    const live = () => db.prepare(`SELECT live_sha256 AS s FROM board_files WHERE board_id = 'b1' AND path = 'img/a.png'`).get();
    expect(live()).toEqual({ s: sha });
    // A rebuild from the events: the old-shape put promotes its upload again, as the server that wrote it served it.
    reproject(db);
    expect(live()).toEqual({ s: sha });
    db.close();
  });

  it('opens a version 4 file at the current version: every post, mark, vote and note kept; read_since set after them; a rebuild agrees', () => {
    const file = path.join(tempDir('mig5'), 'v4.sqlite');
    const v4 = new DatabaseSync(file);
    v4.exec('PRAGMA journal_mode = WAL');
    v4.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 4;').replace(MIGRATIONS[5]!, '').replace(MIGRATIONS[6]!, '').replace(MIGRATIONS[7]!, '').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const u = install(v4, { email: 'owner@example.test', name: 'Robin', voterId: 'robin' });
    const ev = (type: string, payload: Record<string, unknown>, actor: NewEvent['actor'] = 'token:tok_a', auth: NewEvent['auth'] = 'token'): NewEvent =>
      ({ type, ownerId: u.userId, actor, auth, source: 'api', origin: { host: 'mac' }, payload });
    const item = (id: string) => ({ type: 'post', host: 'mac', workspace: 'w', id });
    const spec = { meta: { title: 'Kept' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    commit(v4, [
      ev('post.put', { item: item('p1'), title: 'One', blocks: [], status: 'fyi' }),
      ev('post.put', { item: item('p2'), title: 'Two', blocks: [], status: 'review' }),
      ev('mark.set', { item: item('p1'), mark: 'saved', on: true }, `user:${u.userId}`, 'proxy'),
      ev('mark.set', { item: item('p2'), mark: 'pinned', on: true }, `user:${u.userId}`, 'proxy'),
      ev('board.put', { boardId: 'b1', title: 'Kept', origin: { host: 'mac' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10, spec }),
      ev('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'love' } }, `user:${u.userId}`, 'proxy'),
      ev('board_note.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { text: 'warmer', t: '2026-12-01T00:00:00Z' } }, `user:${u.userId}`, 'proxy'),
    ]);
    const before = contents(v4);
    const newest = String((v4.prepare('SELECT MAX(created_at) AS t FROM posts').get() as { t: string }).t);
    v4.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(contents(db)).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS n FROM item_states').get()).toEqual({ n: 0 });
    const since = String((db.prepare("SELECT value FROM settings WHERE key = 'read_since'").get() as { value: string }).value);
    expect(since >= newest, `read_since ${since}, newest post ${newest}`).toBe(true);
    // A rebuild from the log gives the same rows: the signals are a projection, read_since a setting it leaves alone.
    // FTS5 shadow tables can have a different segment layout after a rebuild. Exclude them from the comparison.
    const rows = (c: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'board_text_data' && k !== 'board_text_idx'));
    reproject(db);
    expect(rows(contents(db))).toEqual(rows(before));
    expect(db.prepare("SELECT value FROM settings WHERE key = 'read_since'").get()).toEqual({ value: since });
    db.close();
  });

  it('opens a version 5 file at the current version: every table it had keeps its definition and every row; board_covers starts empty; a rebuild agrees', () => {
    const file = path.join(tempDir('mig6'), 'v5.sqlite');
    const v5 = new DatabaseSync(file);
    v5.exec('PRAGMA journal_mode = WAL');
    v5.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 5;').replace(MIGRATIONS[6]!, '').replace(MIGRATIONS[7]!, '').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const u = install(v5, { email: 'owner@example.test', name: 'Robin', voterId: 'robin' });
    const ev = (type: string, payload: Record<string, unknown>, actor: NewEvent['actor'] = 'token:tok_a', auth: NewEvent['auth'] = 'token'): NewEvent =>
      ({ type, ownerId: u.userId, actor, auth, source: 'api', origin: { host: 'mac' }, payload });
    const spec = { meta: { title: 'Icons', cover: 'c2' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One', file: 'img/1.jpg' }, { id: 'c2', n: 2, title: 'Two', file: 'img/2.jpg' }] }] }] };
    commit(v5, [
      ev('post.put', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'p1' }, title: 'One', blocks: [], status: 'fyi' }),
      ev('archive.set', { item: { type: 'post', host: 'mac', workspace: 'w', id: 'p1' }, on: true }, `user:${u.userId}`, 'proxy'),
      ev('board.put', { boardId: 'b1', title: 'Icons', origin: { host: 'mac' }, cards: 2, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10, spec }),
      ev('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'love' } }, `user:${u.userId}`, 'proxy'),
    ]);
    const tables = v5.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all().map((r) => String(r.name)).filter((t) => t !== 'item_states'); // step 11 gives item_states its CHECKs, so its definition differs by design (test/item-states.test.ts)
    const defs = Object.fromEntries(tables.map((t) => [t, tableSql(v5, t)]));
    const before = contents(v5);
    v5.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(Object.fromEntries(tables.map((t) => [t, tableSql(db, t)]))).toEqual(defs);
    expect(contents(db)).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS n FROM board_covers').get()).toEqual({ n: 0 });
    // A cover set after the step is a projection like the rest: a rebuild from the log gives the same row.
    commit(db, [ev('board.cover.set', { boardId: 'b1', cardId: 'c1', on: true }, `user:${u.userId}`, 'proxy')]);
    const cover = db.prepare('SELECT * FROM board_covers').all();
    expect(cover).toEqual([expect.objectContaining({ board_id: 'b1', card_id: 'c1' })]);
    const rows = (c: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'board_text_data' && k !== 'board_text_idx'));
    const after = contents(db);
    reproject(db);
    expect(rows(contents(db))).toEqual(rows(after));
    expect(db.prepare('SELECT * FROM board_covers').all()).toEqual(cover);
    db.close();
  });

  it('opens a version 6 file at the current version: every table keeps its definition and every row, every board stays ungrouped; a group set after survives a rebuild', () => {
    const file = path.join(tempDir('mig7'), 'v6.sqlite');
    const v6 = new DatabaseSync(file);
    v6.exec('PRAGMA journal_mode = WAL');
    v6.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 6;').replace(MIGRATIONS[7]!, '').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const u = install(v6, { email: 'owner@example.test', name: 'Robin', voterId: 'robin' });
    const ev = (type: string, payload: Record<string, unknown>, actor: NewEvent['actor'] = 'token:tok_a', auth: NewEvent['auth'] = 'token'): NewEvent =>
      ({ type, ownerId: u.userId, actor, auth, source: 'api', origin: { host: 'mac' }, payload });
    const spec = { meta: { title: 'Icons' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One', file: 'img/1.jpg' }] }] }] };
    const put = (boardId: string): NewEvent => ev('board.put', { boardId, title: 'Icons', origin: { host: 'mac' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10, spec });
    commit(v6, [put('b1'), put('b2'), ev('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'love' } }, `user:${u.userId}`, 'proxy')]);
    const tables = v6.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all().map((r) => String(r.name)).filter((t) => t !== 'item_states'); // step 11 gives item_states its CHECKs, so its definition differs by design (test/item-states.test.ts)
    const defs = Object.fromEntries(tables.map((t) => [t, tableSql(v6, t)]));
    const before = contents(v6);
    v6.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(Object.fromEntries(tables.map((t) => [t, tableSql(db, t)]))).toEqual(defs);
    expect(contents(db)).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS n FROM board_groups').get()).toEqual({ n: 0 });
    commit(db, [ev('board.group.set', { boardId: 'b2', first: 'b1' })]);
    const group = db.prepare('SELECT board_id, first_board_id FROM board_groups').all();
    expect(group).toEqual([{ board_id: 'b2', first_board_id: 'b1' }]);
    reproject(db);
    expect(db.prepare('SELECT board_id, first_board_id FROM board_groups').all()).toEqual(group);
    commit(db, [ev('board.group.set', { boardId: 'b2', first: null })]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM board_groups').get()).toEqual({ n: 0 });
    db.close();
  });
  it('opens a version 7 file at version 8: every table keeps its definition and row; no board is archived, tagged or given a project; a rebuild agrees', () => {
    const file = path.join(tempDir('mig8'), 'v7.sqlite');
    const v7 = new DatabaseSync(file);
    v7.exec('PRAGMA journal_mode = WAL');
    v7.exec(schemaV9().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 7;').replace(MIGRATIONS[8]!, '').replace(MIGRATIONS[9]!, ''));
    const u = install(v7, { email: 'owner@example.test', name: 'Robin', voterId: 'robin' });
    const ev = (type: string, payload: Record<string, unknown>, actor: NewEvent['actor'] = 'token:tok_a', auth: NewEvent['auth'] = 'token'): NewEvent =>
      ({ type, ownerId: u.userId, actor, auth, source: 'api', origin: { host: 'mac' }, payload });
    const spec = { meta: { title: 'Icons' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    commit(v7, [
      ev('board.put', { boardId: 'b1', title: 'Icons', origin: { host: 'mac', repo: 'org/repo' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 10, spec }),
      ev('vote.set', { boardId: 'b1', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'love' } }, `user:${u.userId}`, 'proxy'),
    ]);
    const tables = v7.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all().map((r) => String(r.name)).filter((t) => t !== 'item_states'); // step 11 gives item_states its CHECKs, so its definition differs by design (test/item-states.test.ts)
    const defs = Object.fromEntries(tables.map((t) => [t, tableSql(v7, t)]));
    const before = contents(v7);
    v7.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    expect(Object.fromEntries(tables.map((t) => [t, tableSql(db, t)]))).toEqual(defs);
    expect(contents(db)).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS n FROM board_marks').get()).toEqual({ n: 0 });
    // A mark written after the step is a projection like the rest: replay gives the same row, and a later one merges.
    commit(db, [ev('board.meta.set', { boardId: 'b1', tags: ['hero'], project: 'Brand', archived: true }, `user:${u.userId}`, 'proxy'), ev('board.meta.set', { boardId: 'b1', archived: false })]);
    const marks = db.prepare('SELECT * FROM board_marks').all();
    expect(marks).toEqual([expect.objectContaining({ board_id: 'b1', archived_at: null, tags: '["hero"]', project: 'Brand' })]);
    const rows = (c: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'board_text_data' && k !== 'board_text_idx'));
    const after = contents(db);
    reproject(db);
    expect(rows(contents(db))).toEqual(rows(after));
    expect(db.prepare('SELECT * FROM board_marks').all()).toEqual(marks);
    db.close();
  });
});
