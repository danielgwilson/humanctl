// Check --hidden and --shown on post updates. Updating an imported post clears the old summary and body columns
// because its text now lives in blocks.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { ONE_CARD_BOARD, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const doc = (text: string) => ({ title: 'T', blocks: [{ type: 'text', text }] });

describe('post put fields', () => {
  it('hides a post with hidden: true and shows it with hidden: false; left out, it keeps what it had', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: doc('a'), hidden: true })).status).toBe(200);
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).status).toBe(403);
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: doc('b') });
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).status).toBe(403);
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: doc('c'), hidden: false });
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).status).toBe(200);
  });

  it('drops an imported post\'s summary and body when it is put again as a document', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    commit(t.folder.db, [{
      type: 'post.put', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'import:hub-log', origin: { host: 'mac', workspace: 'w' },
      payload: { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old' }, title: 'Old', summary: 'Old words', body: 'More', blocks: [], status: 'fyi' },
    }]);
    expect(await (await t.req('GET', '/api/posts/mac/w/old', t.asUser())).json()).toMatchObject({ summary: 'Old words', body: 'More' });
    await t.req('PUT', '/api/posts/mac/w/old', t.asToken(token), { document: doc('Old words') });
    expect(await (await t.req('GET', '/api/posts/mac/w/old', t.asUser())).json() as Json).toMatchObject({ summary: null, body: null, blocks: [{ type: 'text', text: 'Old words' }] });
  });

  it('takes an image block that names an upload already on the server by its id with no extension', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    expect((await t.req('PUT', '/api/artifacts/mac/w/old-1', t.asToken(token), { name: 'shot.png', content: png })).status).toBe(200);
    const put = (path: string, type = 'image') => t.req('PUT', '/api/posts/mac/w/p2', t.asToken(token), { document: { title: 'T', blocks: [{ type, path }] } });
    expect((await put('old-1')).status).toBe(200);
    const missing = await put('gone-1');
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ errors: ['gone-1: no picture artifact by that id; upload it first with PUT /api/artifacts/mac/w/<id>'] });
    expect((await put('old-1', 'page')).status).toBe(400);
  });

  it('takes the board block a board\'s feed card holds, and no other', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: ONE_CARD_BOARD })).status).toBe(200);
    const board = { type: 'board', boardId: 'b1', cards: 1 };
    const card = await t.req('PUT', '/api/posts/mac/boards/board-b1', t.asToken(token), { document: { title: 'One card', blocks: [board] }, status: 'done' });
    expect(card.status).toBe(200);
    expect(await (await t.req('GET', '/api/posts/mac/boards/board-b1', t.asUser())).json()).toMatchObject({ status: 'done', blocks: [board] });
    // A put read before the board grew keeps the count the card holds now.
    const two = { meta: { title: 'Two cards', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it' }, { id: 'c2', n: 2, title: 'Wait' }] }] }] };
    expect((await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: two })).status).toBe(200);
    expect((await t.req('PUT', '/api/posts/mac/boards/board-b1', t.asToken(token), { document: { title: 'One card', blocks: [board] } })).status).toBe(200);
    expect(await (await t.req('GET', '/api/posts/mac/boards/board-b1', t.asUser())).json()).toMatchObject({ blocks: [{ type: 'board', boardId: 'b1', cards: 2 }] });
    const other = await t.req('PUT', '/api/posts/mac/w/p9', t.asToken(token), { document: { title: 'T', blocks: [board] } });
    expect(other.status).toBe(400);
    expect(await other.json()).toMatchObject({ errors: ["board b1: a board block comes only from that board's own feed card"] });
  });
});
