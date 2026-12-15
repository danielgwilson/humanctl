import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { appendEvent, commit, install, openDataFolder } from '../src/index.ts';
import { tempDir } from './fixture.ts';

const open = () => openDataFolder(path.join(tempDir('ev'), 'data'));
const owner = { email: 'owner@example.test', name: 'Robin' };

describe('the event log', () => {
  it('appends once per idempotency key', () => {
    const { db } = open();
    const u = install(db, owner);
    const e = { type: 'post.put', ownerId: u.userId, actor: 'token:tok_1', auth: 'token', source: 'api', idempotencyKey: 'k1', payload: { item: { type: 'post', host: 'h', workspace: 'w', id: 'p' }, title: 'T', blocks: [] } } as const;
    const a = commit(db, [e]).events[0]!;
    const b = commit(db, [{ ...e, payload: { ...e.payload, title: 'changed' } }]).events[0]!;
    expect(a.deduped).toBe(false);
    expect(b).toEqual({ ...a, deduped: true });
    expect(db.prepare(`SELECT title FROM posts`).get()?.title).toBe('T');
  });

  it('refuses an actor with the wrong sign-in, in code and in the table', () => {
    const { db } = open();
    const u = install(db, owner);
    expect(() => appendEvent(db, { type: 'x', ownerId: u.userId, actor: 'token:t', auth: 'proxy', source: 'api', payload: {} })).toThrow();
    expect(() => appendEvent(db, { type: 'x', ownerId: u.userId, actor: `user:${u.userId}`, auth: 'token', source: 'api', payload: {} })).toThrow();
    expect(() => db.prepare(`INSERT INTO events (id, type, owner_id, actor, auth, source, created_at, payload) VALUES ('ev_x', 'x', ?, 'system', 'legacy', 'api', 'now', '{}')`).run(u.userId)).toThrow(/CHECK/);
  });

  it('never updates or deletes an event or an import row', () => {
    const { db } = open();
    install(db, owner);
    expect(() => db.exec(`UPDATE events SET type = 'x'`)).toThrow(/append-only/);
    expect(() => db.exec(`DELETE FROM events`)).toThrow(/append-only/);
    const ev = db.prepare('SELECT * FROM events LIMIT 1').get()!;
    expect(() => db.prepare(`INSERT OR REPLACE INTO events (seq, id, type, owner_id, actor, auth, source, created_at, payload) VALUES (?, ?, 'x', ?, 'system', 'system', 'api', 'now', '{}')`).run(ev.seq as number, ev.id as string, ev.owner_id as string)).toThrow(/append-only/);
    expect(() => db.prepare(`REPLACE INTO events (seq, id, type, owner_id, actor, auth, source, created_at, payload) VALUES (?, 'ev_other', 'x', ?, 'system', 'system', 'api', 'now', '{}')`).run(ev.seq as number, ev.owner_id as string)).toThrow(/append-only/);
    expect(db.prepare('SELECT type FROM events').all()).toEqual([{ type: 'voter.link' }]);
    db.prepare(`INSERT INTO import_records (owner_id, import_id, file, line, sha256, kind, outcome, raw, created_at) VALUES ('o', 'i', 'f', 1, 's', 'k', 'raw', 'r', 'now')`).run();
    expect(() => db.exec(`DELETE FROM import_records`)).toThrow(/append-only/);
    expect(() => db.exec(`UPDATE import_records SET raw = ''`)).toThrow(/append-only/);
    expect(() => db.exec(`INSERT OR REPLACE INTO import_records (owner_id, import_id, file, line, sha256, kind, outcome, raw, created_at) VALUES ('o', 'i2', 'f', 1, 's', 'k', 'raw', 'other', 'now')`)).toThrow(/append-only/);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM events').get()?.n)).toBe(1);
  });

  it('has no code path that updates or deletes events', () => {
    const root = path.resolve(import.meta.dirname, '..', '..', '..');
    const hits: string[] = [];
    const walk = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === 'test' || e.name === 'dist') continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.ts$/.test(e.name) && /\b(UPDATE\s+events|DELETE\s+FROM\s+events|DROP\s+TABLE\s+events|REPLACE\s+INTO\s+events|INSERT\s+OR\s+REPLACE\s+INTO\s+events)\b/i.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(root, p));
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });

  it('install links the owner\'s voter and is safe to run again', () => {
    const { db } = open();
    const a = install(db, owner);
    const b = install(db, owner);
    expect(a.userId).toBe(b.userId);
    expect(a.voterId).toBe('robin');
    expect(db.prepare('SELECT voter_id, user_id FROM voters').all()).toEqual([{ voter_id: 'robin', user_id: a.userId }]);
    expect(Number(db.prepare('SELECT COUNT(*) AS n FROM events').get()?.n)).toBe(1);
  });
});
