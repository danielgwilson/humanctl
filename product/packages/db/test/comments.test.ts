// Migration 9 converts each card note to a top-level comment, preserving the author, timestamp and original note row.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { commit, install, openDatabase, reproject, SCHEMA_VERSION, schemaSql, type NewEvent } from '../src/index.ts';
import { DATA_STEPS, schemaVersion } from '../src/migrate.ts';
import { tempDir } from './fixture.ts';

const NOW = '2026-12-01T00:00:00Z';
const pinsOf = (db: DatabaseSync, voter: string, card: string): Array<Record<string, unknown>> =>
  JSON.parse(String(db.prepare('SELECT pins FROM pins WHERE voter_id = ? AND card_id = ?').get(voter, card)?.pins ?? '[]'));

/** A version 8 file: one card with a note and two comments (one positioned), a card with only a note, and a second voter. */
function versionEight(file: string): void {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(schemaSql().replace(`PRAGMA user_version = ${SCHEMA_VERSION};`, 'PRAGMA user_version = 8;'));
  const note = db.prepare(`INSERT INTO board_notes (owner_id, board_id, voter_id, card_id, text, t, src, data, created_at, updated_at, doc_v) VALUES ('o', 'b', ?, ?, ?, ?, ?, '{}', ?, ?, 1)`);
  note.run('robin', 'c1', 'darker, please', '2026-11-20T10:00:00Z', null, NOW, NOW);
  note.run('robin', 'c2', 'second note', '2026-11-20T11:00:00Z', 'talk-track', NOW, NOW);
  note.run('robin', 'c3', '', '2026-11-20T12:00:00Z', null, NOW, NOW); // cleared: nothing to keep
  note.run('sam', 'c1', 'sam on one', '2026-11-21T10:00:00Z', null, NOW, NOW);
  db.prepare(`INSERT INTO pins (owner_id, board_id, voter_id, card_id, pins, file, t, data, created_at, updated_at, doc_v) VALUES ('o', 'b', 'robin', 'c1', ?, 'img/a.jpg', ?, ?, ?, ?, 2)`)
    .run(JSON.stringify([{ n: 1, x: 0.25, y: 0.5, text: 'this corner', t: '2026-11-19T00:00:00Z' }, { n: 2, text: 'top-level already', t: '2026-11-19T01:00:00Z' }]), '2026-11-19T01:00:00Z', JSON.stringify({ w: 800 }), NOW, NOW);
  db.close();
}

describe('step 9: notes become comments', () => {
  it('adds each note to its card as a top-level comment with the voter and time, and keeps the note row', () => {
    const file = path.join(tempDir('cm'), 'b.sqlite');
    versionEight(file);
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(SCHEMA_VERSION);
    // Both kinds on one card: the pinned and the top-level comment stay as they were, the note comes last.
    expect(pinsOf(db, 'robin', 'c1')).toEqual([
      { n: 1, x: 0.25, y: 0.5, text: 'this corner', t: '2026-11-19T00:00:00Z' },
      { n: 2, text: 'top-level already', t: '2026-11-19T01:00:00Z' },
      { n: 3, text: 'darker, please', t: '2026-11-20T10:00:00Z' },
    ]);
    expect(db.prepare(`SELECT file, json_extract(data, '$.w') AS w FROM pins WHERE voter_id = 'robin' AND card_id = 'c1'`).get()).toEqual({ file: 'img/a.jpg', w: 800 });
    expect(pinsOf(db, 'robin', 'c2')).toEqual([{ n: 1, text: 'second note', t: '2026-11-20T11:00:00Z' }]);
    expect(pinsOf(db, 'sam', 'c1')).toEqual([{ n: 1, text: 'sam on one', t: '2026-11-21T10:00:00Z' }]);
    expect(pinsOf(db, 'robin', 'c3')).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM board_notes').get()?.n).toBe(4);
    // The words are searchable as before.
    expect(db.prepare(`SELECT COUNT(*) AS n FROM board_text WHERE kind = 'note'`).get()?.n).toBe(3);
    expect(db.prepare(`SELECT text FROM board_text WHERE kind = 'note' AND voter_id = 'robin' AND card_id = 'c1'`).get()?.text).toBe('this corner\ntop-level already\ndarker, please');
    db.close();
  });

  it('is idempotent: running the step again adds nothing', () => {
    const file = path.join(tempDir('cm'), 'b.sqlite');
    versionEight(file);
    const db = openDatabase(file);
    const before = JSON.stringify(db.prepare('SELECT * FROM pins ORDER BY voter_id, card_id').all());
    DATA_STEPS[9]!(db);
    expect(JSON.stringify(db.prepare('SELECT * FROM pins ORDER BY voter_id, card_id').all())).toBe(before);
    db.close();
    const again = openDatabase(file);
    expect(JSON.stringify(again.prepare('SELECT * FROM pins ORDER BY voter_id, card_id').all())).toBe(before);
    again.close();
  });

  it('a note event folds the same way live, and a note cleared takes its comment away', () => {
    const db = openDatabase(path.join(tempDir('cm'), 'n.sqlite'));
    const u = install(db, { email: 'o@example.test', name: 'Robin', voterId: 'robin' });
    const ev = (type: string, payload: Record<string, unknown>): NewEvent => ({ type, ownerId: u.userId, actor: `user:${u.userId}`, auth: 'proxy', source: 'page', origin: { host: 'mac' }, payload });
    const spec = { meta: { title: 'T' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    commit(db, [ev('board.put', { boardId: 'b', title: 'T', origin: { host: 'mac' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec })]);
    const note = (text: string, t: string) => ev('board_note.set', { boardId: 'b', voterId: 'robin', cardId: 'c1', op: 'set', data: { text, t } });
    commit(db, [note('first', '2026-12-01T00:00:01Z')]);
    commit(db, [note('first, edited', '2026-12-01T00:00:02Z')]);
    expect(pinsOf(db, 'robin', 'c1')).toEqual([{ n: 1, text: 'first, edited', t: '2026-12-01T00:00:01Z' }]);
    // A rebuild from the log gives the same comments.
    reproject(db);
    expect(pinsOf(db, 'robin', 'c1')).toEqual([{ n: 1, text: 'first, edited', t: '2026-12-01T00:00:01Z' }]);
    commit(db, [note('', '2026-12-01T00:00:03Z')]);
    expect(pinsOf(db, 'robin', 'c1')).toEqual([]);
    db.close();
  });

  it('a pins write from the page keeps the note\'s mark, so a later note edits that comment and adds none', () => {
    const db = openDatabase(path.join(tempDir('cm'), 'k.sqlite'));
    const u = install(db, { email: 'o@example.test', name: 'Robin', voterId: 'robin' });
    const ev = (type: string, payload: Record<string, unknown>): NewEvent => ({ type, ownerId: u.userId, actor: `user:${u.userId}`, auth: 'proxy', source: 'page', origin: { host: 'mac' }, payload });
    const spec = { meta: { title: 'T' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    commit(db, [ev('board.put', { boardId: 'b', title: 'T', origin: { host: 'mac' }, cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec })]);
    const note = (text: string) => ev('board_note.set', { boardId: 'b', voterId: 'robin', cardId: 'c1', op: 'set', data: { text, t: '2026-12-01T00:00:01Z' } });
    commit(db, [note('first')]);
    // The page adds its own comment and writes the whole list; its data has no mark.
    const list = [...pinsOf(db, 'robin', 'c1'), { n: 2, text: 'mine', t: '2026-12-01T00:00:02Z' }];
    commit(db, [ev('pin.set', { boardId: 'b', voterId: 'robin', cardId: 'c1', op: 'set', data: { pins: list, t: '2026-12-01T00:00:02Z' } })]);
    commit(db, [note('first, edited')]);
    expect(pinsOf(db, 'robin', 'c1').map((p) => p.text)).toEqual(['first, edited', 'mine']);
    db.close();
  });
});
