import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { commit, install, openDataFolder, reproject, type NewEvent } from '../src/index.ts';
import { tempDir } from './fixture.ts';

function setup() {
  const { db } = openDataFolder(path.join(tempDir('pj'), 'data'));
  const u = install(db, { email: 'owner@example.test', name: 'Robin' });
  const agent = (type: string, payload: Record<string, unknown>, origin: Record<string, unknown> = { host: 'h', workspace: 'w', session: 's' }): NewEvent =>
    ({ type, ownerId: u.userId, actor: 'token:tok_a', auth: 'token', source: 'api', origin, payload });
  const user = (type: string, payload: Record<string, unknown>): NewEvent =>
    ({ type, ownerId: u.userId, actor: `user:${u.userId}`, auth: 'proxy', source: 'page', payload });
  return { db, u, agent, user };
}
const item = (id: string) => ({ type: 'post', host: 'h', workspace: 'w', id });

describe('the projector', () => {
  it('keeps the first answer to a post and records a later one as a conflict', () => {
    const { db, agent, user } = setup();
    commit(db, [agent('post.put', { item: item('p'), title: 'Pick', status: 'review', blocks: [] })]);
    commit(db, [user('post.answer', { item: item('p'), choiceId: 'a', voterId: 'robin' })]);
    commit(db, [user('post.answer', { item: item('p'), choiceId: 'b', voterId: 'robin' })]);
    expect(db.prepare('SELECT choice_id, outcome, via FROM answers ORDER BY seq').all()).toEqual([
      { choice_id: 'a', outcome: 'held', via: 'page' }, { choice_id: 'b', outcome: 'conflict', via: 'page' },
    ]);
    expect(db.prepare('SELECT acked_at FROM posts').get()?.acked_at).toBeTruthy();
  });

  describe('an update to a previously seen post', () => {
    const put = (agent: ReturnType<typeof setup>['agent'], status: string, body: string) =>
      agent('post.put', { item: item('p'), title: 'Integration broken', status, body, blocks: [] });
    const acked = (db: ReturnType<typeof setup>['db']) => db.prepare('SELECT acked_at FROM posts').get()?.acked_at;

    it.each(['blocked', 'review'])('makes a %s post unread again', (status) => {
      const { db, agent, user } = setup();
      commit(db, [put(agent, status, 'day 4')]);
      commit(db, [user('post.seen', { item: item('p') })]);
      expect(acked(db)).toBeTruthy();
      commit(db, [put(agent, status, 'day 5, still broken')]);
      expect(acked(db)).toBeNull();
    });

    it('makes a seen review post unread when only its status changes to blocked', () => {
      const { db, agent, user } = setup();
      commit(db, [put(agent, 'review', 'x')]);
      commit(db, [user('post.seen', { item: item('p') })]);
      commit(db, [put(agent, 'blocked', 'x')]);
      expect(acked(db)).toBeNull();
    });

    it('keeps Seen when the put repeats the same content', () => {
      const { db, agent, user } = setup();
      commit(db, [put(agent, 'blocked', 'day 4')]);
      commit(db, [user('post.seen', { item: item('p') })]);
      commit(db, [put(agent, 'blocked', 'day 4')]);
      expect(acked(db)).toBeTruthy();
    });

    it('keeps Seen on a done post', () => {
      const { db, agent, user } = setup();
      commit(db, [put(agent, 'review', 'x')]);
      commit(db, [user('post.seen', { item: item('p') })]);
      commit(db, [put(agent, 'done', 'shipped')]);
      commit(db, [put(agent, 'done', 'shipped, with a note')]);
      expect(acked(db)).toBeTruthy();
    });

    it('keeps Seen on an answered post', () => {
      const { db, agent, user } = setup();
      commit(db, [put(agent, 'review', 'x')]);
      commit(db, [user('post.answer', { item: item('p'), choiceId: 'a', voterId: 'robin' })]);
      commit(db, [put(agent, 'review', 'x, edited')]);
      expect(acked(db)).toBeTruthy();
    });
  });

  it('settles the same session\'s queued posts when a post is done', () => {
    const { db, agent } = setup();
    commit(db, [agent('post.put', { item: item('a'), title: 'Review me', status: 'review', blocks: [] })]);
    commit(db, [agent('post.put', { item: item('b'), title: 'Shipped', status: 'done', blocks: [] })]);
    expect(db.prepare(`SELECT superseded_by FROM posts WHERE post_id = 'a'`).get()?.superseded_by).toBe('b');
  });

  it('keeps votes when a board is put again under the same id', () => {
    const { db, agent, user } = setup();
    const spec = (ids: string[]) => ({ meta: { title: 'B' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: ids.map((id) => ({ id })) }] }] });
    const put = (ids: string[]) => agent('board.put', { boardId: 'b', title: 'B', cards: ids.length, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 0, spec: spec(ids) });
    commit(db, [put(['c1'])]);
    commit(db, [user('vote.set', { boardId: 'b', voterId: 'robin', cardId: 'c1', op: 'set', data: { v: 'agree' } })]);
    commit(db, [put(['c1', 'c2'])]);
    expect(db.prepare('SELECT card_id, v FROM votes').all()).toEqual([{ card_id: 'c1', v: 'agree' }]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM board_cards').get()?.n).toBe(2);
  });

  // Compare board_text rows, search hits and the integrity check after incremental writes and a rebuild.
  // FTS5 shadow tables (board_text_data and board_text_idx) can vary in layout and row count across both paths.
  it('produces the same index rows, search hits and integrity result after board updates, note edits and deletes as after a rebuild', () => {
    const { db, agent, user } = setup();
    const spec = (title: string, ids: string[], words: string) => ({ meta: { title }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: ids.map((id, i) => ({ id, n: i + 1, title: `${id} ${words}`, prompt: `prompt ${i} ${words}` })) }] }] });
    const put = (boardId: string, ids: string[], words: string) => agent('board.put', { boardId, title: boardId, cards: ids.length, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 0, spec: spec(boardId, ids, words) });
    const note = (boardId: string, cardId: string, text: string | null) => user('board_note.set', { boardId, voterId: 'robin', cardId, op: text === null ? 'delete' : 'set', data: text === null ? {} : { text, t: '2026-12-03T14:00:00Z' } });
    // One write per commit, as the live server takes them.
    const history: NewEvent[] = [
      put('kiln', ['c1', 'c2', 'c3'], 'glaze cone ten'), note('kiln', 'c1', 'too glossy'),
      put('kiln', ['c1', 'c2', 'c3', 'c4'], 'glaze cone six'), note('kiln', 'c2', 'warmer brown'), note('kiln', 'c1', 'matte instead'),
      put('wheel', ['w1', 'w2'], 'centering clay'), note('wheel', 'w1', 'slower spin'),
      put('kiln', ['c2', 'c4'], 'reduction firing'), note('kiln', 'c2', null), note('wheel', 'w2', 'trim the foot'),
      put('wheel', ['w1', 'w2', 'w3'], 'centering porcelain'),
    ];
    for (const e of history) commit(db, [e]);
    const rows = (): string[] => (db.prepare('SELECT kind, board_id, card_id, voter_id, text FROM board_text').all() as Array<Record<string, string>>).map((r) => JSON.stringify(r)).sort();
    const hits = (w: string): string[] => (db.prepare('SELECT kind, board_id, card_id FROM board_text WHERE board_text MATCH ? ORDER BY kind, board_id, card_id').all(`"${w}"`) as Array<Record<string, string>>).map((r) => `${r.kind}:${r.board_id}/${r.card_id}`);
    const words = ['glaze', 'cone', 'six', 'ten', 'reduction', 'firing', 'glossy', 'matte', 'warmer', 'centering', 'porcelain', 'clay', 'slower', 'trim', 'prompt'];
    const integrity = (): void => { db.exec("INSERT INTO board_text(board_text, rank) VALUES('integrity-check', 1)"); };
    integrity();
    const before = { rows: rows(), hits: words.map(hits) };
    // What the history left: kiln's last put (c2, c4, "reduction firing"); c1's note stays though its card went; c2's
    // note was deleted; wheel's last put keeps both of its notes.
    expect(hits('reduction')).toEqual(['card:kiln/c2', 'card:kiln/c4']);
    expect(hits('glaze')).toEqual([]);
    expect(hits('matte')).toEqual(['note:kiln/c1']);
    expect(hits('warmer')).toEqual([]);
    expect(hits('porcelain')).toEqual(['card:wheel/w1', 'card:wheel/w2', 'card:wheel/w3']);
    reproject(db);
    integrity();
    expect(rows()).toEqual(before.rows);
    expect(words.map(hits)).toEqual(before.hits);
  });
});
