// Check each event that changes whether an item needs attention (src/waits.ts), the asks constraints and migration 10.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { ASK_WAITS_SQL, commit, install, openDataFolder, openDatabase, POST_WAITS_SQL, reproject, schemaSql, type NewEvent, waitsOnHim } from '../src/index.ts';
import { tempDir } from './fixture.ts';

function setup() {
  const { db } = openDataFolder(path.join(tempDir('wt'), 'data'));
  const u = install(db, { email: 'owner@example.test', name: 'Robin' });
  const agent = (type: string, payload: Record<string, unknown>): NewEvent => ({ type, ownerId: u.userId, actor: 'token:tok_a', auth: 'token', source: 'api', origin: { host: 'h', workspace: 'w', session: 's' }, payload });
  const user = (type: string, payload: Record<string, unknown>): NewEvent => ({ type, ownerId: u.userId, actor: `user:${u.userId}`, auth: 'proxy', source: 'page', payload });
  const postWaits = (id = 'p'): boolean => waitsOnHim(db.prepare('SELECT * FROM posts WHERE item_key = ?').get(`post:h/w/${id}`)!);
  const askRow = (id = 'a') => db.prepare('SELECT * FROM asks WHERE item_key = ?').get(`ask:h/w/${id}`)!;
  const askWaits = (id = 'a'): boolean => waitsOnHim(askRow(id));
  // The SQL fragments say what the TS predicate says, row by row.
  const sqlAgrees = (): void => {
    for (const r of db.prepare('SELECT *, ' + POST_WAITS_SQL + ' AS w FROM posts').all()) expect(Boolean(r.w)).toBe(waitsOnHim(r));
    for (const r of db.prepare('SELECT *, ' + ASK_WAITS_SQL + ' AS w FROM asks').all()) expect(Boolean(r.w)).toBe(waitsOnHim(r));
  };
  return { db, agent, user, postWaits, askRow, askWaits, sqlAgrees };
}
const post = (id: string) => ({ type: 'post', host: 'h', workspace: 'w', id });
const ask = (id: string) => ({ type: 'ask', host: 'h', workspace: 'w', id });
const putPost = (status = 'review', extra: Record<string, unknown> = {}) => ({ item: post('p'), title: 'P', status, blocks: [], ...extra });
const putAsk = (status = 'open', extra: Record<string, unknown> = {}) => ({ item: ask('a'), title: 'A', status, options: [{ id: 'a', label: 'A' }], ...extra });

describe('a post or note needing attention', () => {
  it('put in review or blocked waits; fyi and done do not', () => {
    const { db, agent, postWaits, sqlAgrees } = setup();
    commit(db, [agent('post.put', putPost('review'))]); expect(postWaits()).toBe(true);
    commit(db, [agent('post.put', putPost('blocked'))]); expect(postWaits()).toBe(true);
    commit(db, [agent('post.put', putPost('fyi'))]); expect(postWaits()).toBe(false);
    commit(db, [agent('post.put', putPost('review'))]); expect(postWaits()).toBe(true);
    commit(db, [agent('post.put', putPost('done'))]); expect(postWaits()).toBe(false);
    sqlAgrees();
  });

  it('seen settles it, unread brings it back, and a put to review after a close asks again', () => {
    const { db, agent, user, postWaits, sqlAgrees } = setup();
    commit(db, [agent('post.put', putPost())]);
    commit(db, [user('post.seen', { item: post('p') })]); expect(postWaits()).toBe(false);
    commit(db, [user('post.seen', { item: post('p'), on: false })]); expect(postWaits()).toBe(true);
    commit(db, [agent('post.close', { item: post('p'), status: 'withdrawn' })]); expect(postWaits()).toBe(false);
    sqlAgrees();
    commit(db, [agent('post.put', putPost('review', { reopen: true }))]); expect(postWaits()).toBe(true);
    sqlAgrees();
  });

  it('an agent close ends the wait even on an unseen post', () => {
    const { db, agent, postWaits } = setup();
    commit(db, [agent('post.put', putPost('blocked'))]);
    commit(db, [agent('post.close', { item: post('p'), status: 'expired' })]);
    expect(postWaits()).toBe(false);
  });

  it('an answer settles it, and marking it unread does not bring it back (the rule in waits.ts)', () => {
    const { db, agent, user, postWaits } = setup();
    commit(db, [agent('post.put', putPost())]);
    commit(db, [user('post.answer', { item: post('p'), choiceId: 'a', voterId: 'robin' })]); expect(postWaits()).toBe(false);
    commit(db, [user('post.seen', { item: post('p'), on: false })]);
    expect(postWaits()).toBe(false);
    expect(db.prepare('SELECT acked_at FROM posts').get()?.acked_at).toBeTruthy();
  });

  it('a later put to review clears the held answer and waits again', () => {
    const { db, agent, user, postWaits } = setup();
    commit(db, [agent('post.put', putPost())]);
    commit(db, [user('post.answer', { item: post('p'), choiceId: 'a', voterId: 'robin' })]);
    commit(db, [agent('post.put', putPost('review', { reopen: true }))]);
    expect(postWaits()).toBe(true);
  });

  it('a done post settles the session\'s earlier queued posts, a note and a post alike, at the same time too', () => {
    const { db, agent, postWaits } = setup();
    const at = '2026-12-01T00:00:00.000Z';
    commit(db, [agent('post.put', { ...putPost(), createdAt: at }), agent('note.put', { item: { type: 'note', host: 'h', workspace: 'w', id: 'n' }, message: 'hm', level: 'review', ts: at })]);
    expect(postWaits()).toBe(true);
    commit(db, [agent('note.put', { item: { type: 'note', host: 'h', workspace: 'w', id: 'n2' }, message: 'done', level: 'done', ts: at })]);
    expect(waitsOnHim(db.prepare(`SELECT * FROM posts WHERE item_key = 'note:h/w/n'`).get()!)).toBe(false);
  });
});

describe('an ask needing attention', () => {
  it('open and blocked wait; a blocked put reopens an answered ask', () => {
    const { db, agent, user, askRow, askWaits, sqlAgrees } = setup();
    commit(db, [agent('ask.put', putAsk('open'))]); expect(askWaits()).toBe(true);
    commit(db, [agent('ask.put', putAsk('blocked'))]); expect(askWaits()).toBe(true); expect(askRow().status).toBe('blocked');
    commit(db, [user('ask.answer', { item: ask('a'), choiceId: 'a', voterId: 'robin' })]);
    expect(askWaits()).toBe(false); expect(askRow().status).toBe('answered');
    commit(db, [agent('ask.put', putAsk('blocked', { updatedAt: '2999-01-01T00:00:00.000Z' }))]);
    expect(askWaits()).toBe(true); expect(askRow().answer_id).toBeNull();
    sqlAgrees();
  });

  it('a close ends the wait and sets the close status', () => {
    const { db, agent, askRow, askWaits, sqlAgrees } = setup();
    commit(db, [agent('ask.put', putAsk())]);
    commit(db, [agent('ask.close', { item: ask('a'), status: 'expired' })]);
    expect(askWaits()).toBe(false);
    expect(askRow()).toMatchObject({ status: 'expired', close_status: 'expired' });
    expect(askRow().closed_at).toBeTruthy();
    sqlAgrees();
  });

  it('a close with a status outside the set closes as closed', () => {
    const { db, agent, askRow } = setup();
    commit(db, [agent('ask.put', putAsk())]);
    commit(db, [agent('ask.close', { item: ask('a'), status: 'gone' })]);
    expect(askRow()).toMatchObject({ status: 'closed', close_status: 'closed' });
  });

  it('an answer to a closed ask is kept as a conflict and changes neither status nor closed_at', () => {
    const { db, agent, user, askRow } = setup();
    commit(db, [agent('ask.put', putAsk())]);
    commit(db, [agent('ask.close', { item: ask('a'), status: 'withdrawn' })]);
    const before = askRow();
    commit(db, [user('ask.answer', { item: ask('a'), choiceId: 'a', voterId: 'robin' })]);
    expect(askRow()).toMatchObject({ status: 'withdrawn', closed_at: before.closed_at, answer_id: null });
    expect(db.prepare('SELECT outcome FROM answers').all()).toEqual([{ outcome: 'conflict' }]);
  });

  it('a close after an answer sets the close status and keeps the answer', () => {
    const { db, agent, user, askRow, askWaits } = setup();
    commit(db, [agent('ask.put', putAsk())]);
    commit(db, [user('ask.answer', { item: ask('a'), choiceId: 'a', voterId: 'robin' })]);
    commit(db, [agent('ask.close', { item: ask('a'), status: 'closed' })]);
    expect(askRow()).toMatchObject({ status: 'closed', close_status: 'closed' });
    expect(askRow().answer_id).toBeTruthy();
    expect(askWaits()).toBe(false);
  });

  it('a put that says withdrawn with no close object closes the ask', () => {
    const { db, agent, askRow } = setup();
    commit(db, [agent('ask.put', putAsk('withdrawn'))]);
    expect(askRow()).toMatchObject({ status: 'withdrawn', close_status: 'withdrawn' });
  });

  it('a put that says answered with no usable answer stays answered, and an unknown status does not wait', () => {
    const { db, agent, askRow, askWaits } = setup();
    commit(db, [agent('ask.put', putAsk('answered'))]);
    expect(askRow()).toMatchObject({ status: 'answered', answer_id: null });
    expect(askWaits()).toBe(false);
    commit(db, [agent('ask.put', { ...putAsk('bogus'), item: ask('b') })]);
    expect(askRow('b')).toMatchObject({ status: 'closed', close_status: 'closed' });
    expect(askWaits('b')).toBe(false);
  });

  it('a put after a close reopens it only when newer, and a second close does not replace the first', () => {
    const { db, agent, askRow, askWaits } = setup();
    commit(db, [agent('ask.put', putAsk())]);
    commit(db, [agent('ask.close', { item: ask('a'), status: 'withdrawn' })]);
    commit(db, [agent('ask.close', { item: ask('a'), status: 'expired' })]);
    expect(askRow().status).toBe('withdrawn');
    commit(db, [agent('ask.put', putAsk('open', { updatedAt: '2999-01-01T00:00:00.000Z' }))]);
    expect(askWaits()).toBe(true);
    expect(askRow()).toMatchObject({ close_status: null, closed_at: null });
  });
});

describe('the asks CHECKs', () => {
  const insert = (db: DatabaseSync, over: Record<string, unknown>): void => {
    const r = { owner_id: 'u', item_key: 'ask:h/w/x', host: 'h', workspace: 'w', ask_id: 'x', title: 't', status: 'open', close_status: null, closed_at: null, origin: '{}', created_at: 't', updated_at: 't', received_at: 't', last_seq: 1, ...over };
    db.prepare(`INSERT INTO asks (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r) as Array<string | number | null>);
  };
  const { db } = setup();

  it('rejects status bogus', () => { expect(() => insert(db, { status: 'bogus' })).toThrow(/CHECK/); });
  it('rejects a close time with no close status, and the reverse', () => {
    expect(() => insert(db, { status: 'closed', closed_at: 't' })).toThrow(/CHECK/);
    expect(() => insert(db, { close_status: 'closed' })).toThrow(/CHECK/);
  });
  it('rejects a close status that is not the status, and an open status with a close', () => {
    expect(() => insert(db, { status: 'expired', close_status: 'closed', closed_at: 't' })).toThrow(/CHECK/);
    expect(() => insert(db, { status: 'open', close_status: 'closed', closed_at: 't' })).toThrow(/CHECK/);
  });
  it.each(['open', 'answered', 'blocked'])('takes %s with no close', (status) => { insert(db, { status, item_key: `ask:h/w/${status}` }); });
  it.each(['withdrawn', 'expired', 'closed', 'deleted'])('takes %s with its close', (status) => { insert(db, { status, close_status: status, closed_at: 't', item_key: `ask:h/w/${status}` }); });
});

describe('migration step 10', () => {
  it('normalises asks written before the CHECKs, keeps every row, and ends on the new table', () => {
    const file = path.join(tempDir('wt10'), 'old.sqlite');
    // Version 9: the schema as it was, asks without CHECKs, and the version before this step.
    const sql = schemaSql().replace('PRAGMA user_version = 11;', 'PRAGMA user_version = 9;')
      .replace(/CHECK \(status IN \('open'[^\n]*?\)\),/, ',')
      .replace(/ {2}CHECK \(close_status IS NULL[\s\S]*?status = close_status\)\n/, '').replace('PRIMARY KEY (owner_id, item_key),\n  -- A close', 'PRIMARY KEY (owner_id, item_key)\n  -- A close');
    const old = new DatabaseSync(file);
    old.exec(sql);
    const ins = old.prepare(`INSERT INTO asks (owner_id, item_key, host, workspace, ask_id, title, status, answer_id, close_status, closed_at, origin, created_at, updated_at, received_at, last_seq) VALUES ('u', ?, 'h', 'w', ?, 't', ?, ?, ?, ?, '{}', 'c', 'u1', 'r', 1)`);
    ins.run('ask:h/w/free', 'free', 'whatever', null, null, null);          // an unknown status, no close: closed at updated_at
    ins.run('ask:h/w/plain', 'plain', 'answered', null, null, null);         // answered with no answer row: stays answered
    ins.run('ask:h/w/ans', 'ans', 'open', 'an1', null, null);                // an answer held: answered
    ins.run('ask:h/w/blk', 'blk', 'blocked', null, null, null);              // stays blocked
    ins.run('ask:h/w/gone', 'gone', 'withdrawn', null, null, null);          // a close status with no time: closes at updated_at
    ins.run('ask:h/w/ansclosed', 'ansclosed', 'answered', 'an2', 'closed', 'ct'); // answered then closed: closed, answer kept
    ins.run('ask:h/w/text', 'text', 'closed', null, 'sometext', 'ct');       // free-text close status: closed
    ins.run('ask:h/w/stray', 'stray', 'open', null, 'withdrawn', null);      // a close status with no time: cleared
    old.close();
    const db = openDatabase(file);
    const rows = Object.fromEntries(db.prepare('SELECT ask_id, status, close_status, closed_at, answer_id FROM asks').all().map((r) => [r.ask_id, r]));
    expect(Object.keys(rows)).toHaveLength(8);
    expect(rows.free).toMatchObject({ status: 'closed', close_status: 'closed', closed_at: 'u1' });
    expect(rows.plain).toMatchObject({ status: 'answered', close_status: null });
    expect(rows.ans).toMatchObject({ status: 'answered', answer_id: 'an1' });
    expect(rows.blk).toMatchObject({ status: 'blocked' });
    expect(rows.gone).toMatchObject({ status: 'withdrawn', close_status: 'withdrawn', closed_at: 'u1' });
    expect(rows.ansclosed).toMatchObject({ status: 'closed', close_status: 'closed', closed_at: 'ct', answer_id: 'an2' });
    expect(rows.text).toMatchObject({ status: 'closed', close_status: 'closed' });
    expect(rows.stray).toMatchObject({ status: 'open', close_status: null, closed_at: null });
    const fresh = openDatabase(path.join(tempDir('wt10'), 'new.sqlite'));
    const sqlOf = (d: DatabaseSync): string => String(d.prepare(`SELECT sql FROM sqlite_master WHERE name = 'asks'`).get()?.sql).replace(/\s+/g, ' ');
    expect(sqlOf(db)).toBe(sqlOf(fresh));
    db.close(); fresh.close();
  });

  it('puts an answered post made unread by an earlier build back to Seen', () => {
    const file = path.join(tempDir('wt10'), 'old.sqlite');
    const old = new DatabaseSync(file);
    old.exec(schemaSql().replace('PRAGMA user_version = 11;', 'PRAGMA user_version = 9;'));
    old.exec(`INSERT INTO posts (owner_id, item_key, kind, host, workspace, post_id, title, blocks, status, meta, origin, created_at, updated_at, last_seq) VALUES ('u', 'post:h/w/p', 'post', 'h', 'w', 'p', 't', '[]', 'review', '{}', '{}', 'c', 'u', 1)`);
    old.exec(`INSERT INTO answers (owner_id, answer_id, ask_key, voter_id, actor, via, choice_id, answered_at, outcome, seq) VALUES ('u', 'an', 'post:h/w/p', 'v', 'user:u', 'page', 'a', '2026-12-01T00:00:00.000Z', 'held', 2)`);
    old.close();
    const db = openDatabase(file);
    expect(db.prepare('SELECT acked_at FROM posts').get()?.acked_at).toBe('2026-12-01T00:00:00.000Z');
    db.close();
  });
});

describe('replay', () => {
  it('reproject gives the same asks and posts', () => {
    const { db, agent, user } = setup();
    commit(db, [agent('ask.put', putAsk()), agent('ask.put', { ...putAsk(), item: ask('b') }), agent('post.put', putPost())]);
    commit(db, [user('ask.answer', { item: ask('a'), choiceId: 'a', voterId: 'robin' }), agent('ask.close', { item: ask('a'), status: 'closed' }), user('post.answer', { item: post('p'), choiceId: 'a', voterId: 'robin' })]);
    commit(db, [user('post.seen', { item: post('p'), on: false }), user('ask.answer', { item: ask('b'), choiceId: 'a', voterId: 'robin' })]);
    const dump = (): string => JSON.stringify([db.prepare('SELECT * FROM asks ORDER BY item_key').all(), db.prepare('SELECT * FROM posts ORDER BY item_key').all()]);
    const before = dump();
    reproject(db);
    expect(dump()).toBe(before);
  });
});
