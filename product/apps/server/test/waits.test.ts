// Check that the feed count, Hidden summary, post response and ask's needsYou field agree on whether closed,
// answered and blocked items still need a response (@humanctl/db waits.ts).

import path from 'node:path';

import { commit, install, openDataFolder, type NewEvent } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { hiddenSummary } from '../src/reads/hidden-list.ts';
import { feedPage } from '../src/reads/posts.ts';
import { tempDir } from './helpers.ts';

function setup() {
  const { db } = openDataFolder(path.join(tempDir('waits'), 'data'));
  const u = install(db, { email: 'owner@example.test', name: 'Robin' });
  const agent = (type: string, payload: Record<string, unknown>): NewEvent => ({ type, ownerId: u.userId, actor: 'token:tok_a', auth: 'token', source: 'api', origin: { host: 'h', workspace: 'w' }, payload });
  const user = (type: string, payload: Record<string, unknown>): NewEvent => ({ type, ownerId: u.userId, actor: `user:${u.userId}`, auth: 'proxy', source: 'page', payload });
  const counts = () => ({ feed: feedPage(db, u.userId, { limit: 50, showHidden: true, person: true }).needsYou, hidden: hiddenSummary(db, u.userId, true).needsYou });
  return { db, agent, user, counts, owner: u.userId };
}
const post = (id: string) => ({ type: 'post', host: 'h', workspace: 'w', id });
const ask = (id: string) => ({ type: 'ask', host: 'h', workspace: 'w', id });
const put = (id: string) => ({ item: post(id), title: id, status: 'review', blocks: [], hidden: true });

describe('the count of hidden items that need a response', () => {
  it('leaves a closed hidden post out, as the feed count does', () => {
    const { db, agent, counts } = setup();
    commit(db, [agent('post.put', put('open')), agent('post.put', put('shut'))]);
    expect(counts()).toEqual({ feed: 2, hidden: 2 });
    commit(db, [agent('post.close', { item: post('shut'), status: 'withdrawn' })]);
    expect(counts()).toEqual({ feed: 1, hidden: 1 });
  });

  it('counts a blocked hidden ask and leaves an answered or closed one out', () => {
    const { db, agent, user, counts } = setup();
    const put = (id: string, status: string) => agent('ask.put', { item: ask(id), title: id, status, options: [{ id: 'a', label: 'A' }], hidden: true });
    commit(db, [put('b', 'blocked'), put('o', 'open'), put('a', 'open'), put('c', 'open')]);
    expect(counts().hidden).toBe(4);
    commit(db, [user('ask.answer', { item: ask('a'), choiceId: 'a', voterId: 'robin' }), agent('ask.close', { item: ask('c'), status: 'withdrawn' })]);
    expect(counts()).toEqual({ feed: 2, hidden: 2 });
  });
});
