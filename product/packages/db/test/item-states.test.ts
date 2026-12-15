// Test Archive, Not interested and Read transitions together with the row constraints on item_states.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { commit, install, openDataFolder, reproject, schemaSql, type NewEvent } from '../src/index.ts';
import { ITEM_STATES_SQL, migrate, MIGRATIONS } from '../src/migrate.ts';
import { tempDir } from './fixture.ts';

const item = { type: 'post', host: 'h', workspace: 'w', id: 'p1' };
type Ev = 'archive on' | 'archive off' | 'ni on' | 'ni off' | 'read' | 'unread';
const EVENTS: Ev[] = ['archive on', 'archive off', 'ni on', 'ni off', 'read', 'unread'];
/** The archive axes as (archived via, Not interested), and the read axis, in a short form. */
type S = { via: 'archive' | 'not_interested' | null; ni: boolean; read: 0 | 1 | null };

function setup() {
  const { db } = openDataFolder(path.join(tempDir('is'), 'data'));
  const u = install(db, { email: 'owner@example.test', name: 'Robin' });
  const send = (e: Ev): void => {
    const [type, payload]: [string, Record<string, unknown>] =
      e === 'archive on' ? ['archive.set', { on: true }] : e === 'archive off' ? ['archive.set', { on: false }]
        : e === 'ni on' ? ['not_interested.set', { on: true }] : e === 'ni off' ? ['not_interested.set', { on: false }]
          : ['read.set', { read: e === 'read' }];
    const ev: NewEvent = { type, ownerId: u.userId, actor: `user:${u.userId}`, auth: 'proxy', source: 'page', payload: { item, ...payload } };
    commit(db, [ev]);
  };
  const state = (): S => {
    const r = db.prepare('SELECT archived_at, archived_via, not_interested_at, read, read_at FROM item_states').get();
    return r ? { via: r.archived_via as S['via'], ni: r.not_interested_at !== null, read: r.read as S['read'] } : { via: null, ni: false, read: null };
  };
  return { db, send, state };
}

/** The table. Archive and Not interested move the archive axes; Read moves only the read axis. */
function next(s: S, e: Ev): S {
  switch (e) {
    case 'archive on': return { ...s, via: 'archive' };
    case 'archive off': return { ...s, via: null, ni: false };
    case 'ni on': return { ...s, ni: true, via: s.via ?? 'not_interested' };
    case 'ni off': return { ...s, ni: false, via: s.via === 'not_interested' ? null : s.via };
    case 'read': return { ...s, read: 1 };
    case 'unread': return { ...s, read: 0 };
  }
}

// How to reach each state from an empty item.
const REACH: Record<string, Ev[]> = {
  'none': [],
  'archived by hand': ['archive on'],
  'not interested (archived by it)': ['ni on'],
  'not interested over a hand archive': ['archive on', 'ni on'],
  'read': ['read'],
  'unread': ['read', 'unread'],
  'archived and read': ['archive on', 'read'],
  'not interested and unread': ['ni on', 'read', 'unread'],
};

describe('item_states transitions', () => {
  it('keeps a manual archive when Not interested is switched on and off', () => {
    const { send, state } = setup();
    send('ni on'); send('archive on'); send('ni off');
    expect(state()).toEqual({ via: 'archive', ni: false, read: null });
  });

  it('gives the same result in the reverse order', () => {
    const { send, state } = setup();
    send('archive on'); send('ni on'); send('ni off');
    expect(state()).toEqual({ via: 'archive', ni: false, read: null });
  });

  it('unarchives an item Not interested archived when Not interested is switched off', () => {
    const { send, state } = setup();
    send('ni on'); send('ni off');
    expect(state()).toEqual({ via: null, ni: false, read: null });
  });

  it('keeps the first archive time when Archive takes over from Not interested', () => {
    const { db, send } = setup();
    send('ni on');
    const t = db.prepare('SELECT archived_at FROM item_states').get()?.archived_at;
    send('archive on');
    expect(db.prepare('SELECT archived_at, archived_via, not_interested_at FROM item_states').get()).toMatchObject({ archived_at: t, archived_via: 'archive' });
  });

  describe.each(Object.entries(REACH))('from %s', (_name, path_) => {
    it.each(EVENTS)('on %s', (e) => {
      const { db, send, state } = setup();
      for (const p of path_) send(p);
      const before = state();
      send(e);
      expect(state()).toEqual(next(before, e));
      // Every state this lands in satisfies the CHECKs: the write would have thrown otherwise. A cleared item has no row.
      const rows = db.prepare('SELECT COUNT(*) AS n FROM item_states').get()?.n;
      const after = next(before, e);
      expect(rows).toBe(after.via || after.ni || after.read !== null ? 1 : 0);
    });
  });

  it('rebuilds the same state when the events are projected again, in any order of the first three', () => {
    for (const seq of [['ni on', 'archive on', 'ni off'], ['archive on', 'ni on', 'ni off'], ['ni on', 'ni off', 'archive on', 'read']] as Ev[][]) {
      const { db, send, state } = setup();
      for (const e of seq) send(e);
      const before = state();
      reproject(db);
      expect(state()).toEqual(before);
    }
  });
});

describe('item_states CHECK constraints', () => {
  const T = '2026-12-01T00:00:00Z';
  type Row = readonly [string | null, string | null, string | null, number | null, string | null];
  const insert = (db: DatabaseSync, [a, via, ni, read, readAt]: Row): void => {
    db.prepare('INSERT INTO item_states (owner_id, item_key, archived_at, archived_via, not_interested_at, read, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('o', `k${Math.random()}`, a, via, ni, read, readAt);
  };
  it.each([
    ['a reason without an archive', [null, 'archive', null, null, null]],
    ['an archive without a reason', [T, null, null, null, null]],
    ['Not interested without an archive', [null, null, T, null, null]],
    ['a read time on an item not read', [null, null, null, 0, T]],
    ['a read time with no read flag', [null, null, null, null, T]],
    ['a read item with no time', [null, null, null, 1, null]],
  ] as [string, Row][])('refuses %s', (_n, row) => {
    const { db } = setup();
    expect(() => insert(db, row)).toThrow(/CHECK/);
  });
  it.each([
    ['archived by hand', [T, 'archive', null, null, null]],
    ['archived by Not interested', [T, 'not_interested', T, null, null]],
    ['Not interested over a hand archive', [T, 'archive', T, 1, T]],
    ['unread', [null, null, null, 0, null]],
  ] as [string, Row][])('accepts %s', (_n, row) => {
    const { db } = setup();
    expect(() => insert(db, row)).not.toThrow();
  });

  it('has the table text of schema.sql in migrate.ts', () => {
    expect(schemaSql()).toContain(ITEM_STATES_SQL);
  });

  it('migrates rows from version 10 that the CHECKs would refuse, and keeps the lawful ones', () => {
    const db = new DatabaseSync(':memory:');
    const old = ITEM_STATES_SQL.replace(/,(\n {2}CHECK[^\n]*)+/g, '');
    expect(old).not.toContain('CHECK ((archived');
    db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT) STRICT;
INSERT INTO settings VALUES ('read_since', '2026-11-01T00:00:00.000Z', 'x');
${old}
PRAGMA user_version = 10;`);
    const ins = db.prepare('INSERT INTO item_states VALUES (?, ?, ?, ?, ?, ?, ?)');
    ins.run('o', 'ok', T, 'archive', null, 1, T);
    ins.run('o', 'noreason', T, null, null, null, null);
    ins.run('o', 'orphanvia', null, 'archive', null, null, null);
    ins.run('o', 'nionly', null, null, T, null, null);
    ins.run('o', 'readat0', null, null, null, 0, T);
    ins.run('o', 'readnull', null, null, null, 1, null);
    expect(migrate(db, 11)).toEqual([11]);
    const get = (k: string) => db.prepare('SELECT archived_at, archived_via, not_interested_at, read, read_at FROM item_states WHERE item_key = ?').get(k);
    expect(get('ok')).toEqual({ archived_at: T, archived_via: 'archive', not_interested_at: null, read: 1, read_at: T });
    expect(get('noreason')).toMatchObject({ archived_at: T, archived_via: 'archive' });
    expect(get('orphanvia')).toMatchObject({ archived_at: null, archived_via: null });
    expect(get('nionly')).toMatchObject({ archived_at: T, archived_via: 'not_interested', not_interested_at: T });
    expect(get('readat0')).toMatchObject({ read: 0, read_at: null });
    expect(get('readnull')).toMatchObject({ read: 1, read_at: '2026-11-01T00:00:00.000Z' });
    expect(db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'item_states'`).get()?.sql).toBe(ITEM_STATES_SQL.slice(0, -1));
    expect(MIGRATIONS[11]).toBe('');
  });
});
