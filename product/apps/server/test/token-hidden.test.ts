// A token can read its host's hidden boards, votes, exports and files. Reject other hosts' tokens and require
// ?hidden=1 for a person.

import crypto from 'node:crypto';

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type T = ReturnType<typeof testApp>;
const hide = (t: T, scope: string, key: string) => commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope, key, hidden: true } }]);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const SPEC = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }] }] }] };

describe('a hidden board, read by the token of its own host', () => {
  it('reads the board, its votes, its export and its files; others stay refused', async () => {
    const t = testApp();
    const own = await t.issue('mac');
    const other = await t.issue('vm');
    expect((await t.req('POST', '/api/boards/gift/files', t.asToken(own), { path: 'img/a.png', content: PNG })).status).toBe(200);
    // The board put names the upload so the page can serve it.
    expect((await t.req('PUT', '/api/boards/gift', t.asToken(own), { spec: SPEC, files: { 'img/a.png': crypto.createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex') } })).status).toBe(200);
    await t.req('PUT', '/api/boards/gift/votes/c1', t.asUser(), { v: 'agree' });
    hide(t, 'board', 'gift');
    const board = await t.req('GET', '/api/boards/gift', t.asToken(own));
    expect(board.status).toBe(200);
    expect(await board.json()).toMatchObject({ boardId: 'gift', hidden: true });
    for (const path of ['/api/boards/gift/votes', '/api/boards/gift/export', '/api/boards/gift/files/img/a.png']) {
      expect((await t.req('GET', path, t.asToken(own))).status, `own token ${path}`).toBe(200);
      expect((await t.req('GET', path, t.asToken(other))).status, `other host ${path}`).toBe(403);
      expect((await t.req('GET', path, t.asUser())).status, `person ${path}`).toBe(403);
      expect((await t.req('GET', `${path}?hidden=1`, t.asUser())).status, `person ?hidden=1 ${path}`).toBe(200);
    }
    expect((await t.req('GET', '/api/boards/gift', t.asToken(other))).status).toBe(403);
    expect((await t.req('GET', '/api/boards/gift', t.asUser())).status).toBe(403);
  });

  it('reads the files of its own hidden post, as it reads the post', async () => {
    const t = testApp();
    const own = await t.issue('mac');
    expect((await t.req('PUT', '/api/artifacts/mac/w/p1-1.png', t.asToken(own), { name: 'shot.png', content: PNG })).status).toBe(200);
    expect((await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(own), { document: { ...DOC, blocks: [{ type: 'image', path: 'p1-1.png' }] } })).status).toBe(200);
    hide(t, 'item', 'post:mac/w/p1');
    expect((await t.req('GET', '/api/files/mac/w/p1-1.png', t.asToken(own))).status).toBe(200);
    expect((await t.req('GET', '/api/files/mac/w/p1-1.png', t.asToken(await t.issue('vm')))).status).toBe(403);
    expect((await t.req('GET', '/api/files/mac/w/p1-1.png', t.asUser())).status).toBe(403);
  });

  it('hides a hidden item\'s picture from a person by any id, imported or uploaded, unless a visible item shows it too', async () => {
    const t = testApp();
    const own = await t.issue('mac');
    const pic = async (id: string) => expect((await t.req('PUT', `/api/artifacts/mac/w/${id}`, t.asToken(own), { name: 'shot.png', content: PNG })).status, id).toBe(200);
    const status = async (id: string, q = '') => (await t.req('GET', `/api/files/mac/w/${id}${q}`, t.asUser())).status;
    const sys = { ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'import:hub-log', origin: { host: 'mac', workspace: 'w' } } as const;
    // Check the LIKE prefilter with underscores in the uploaded picture id and the post id.
    for (const id of ['my_post-1.png', 'shot_1.png', 'old_1', 'ask_pic', 'shared_1.png']) await pic(id);
    await t.req('PUT', '/api/posts/mac/w/my_post', t.asToken(own), { document: { title: 'A', blocks: [{ type: 'image', path: 'my_post-1.png' }] } });
    await t.req('PUT', '/api/posts/mac/w/p2', t.asToken(own), { document: { title: 'B', blocks: [{ type: 'images', paths: ['shot_1.png', 'shared_1.png'] }] } });
    // An imported post's media block and an imported ask's pictures.
    commit(t.folder.db, [
      { ...sys, type: 'post.put', payload: { item: { type: 'post', host: 'mac', workspace: 'w', id: 'old' }, title: 'Old', blocks: [{ type: 'media', artifacts: ['old_1'], layout: 'row' }], status: 'fyi' } },
      { ...sys, type: 'ask.put', payload: { item: { type: 'ask', host: 'mac', workspace: 'w', id: 'q1' }, title: 'Pick', prompt: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], artifactIds: ['ask_pic'] } },
    ]);
    // A visible post that shows the same picture as a hidden one.
    await t.req('PUT', '/api/posts/mac/w/p3', t.asToken(own), { document: { title: 'C', blocks: [{ type: 'image', path: 'shared_1.png' }] } });
    for (const key of ['post:mac/w/my_post', 'post:mac/w/p2', 'post:mac/w/old', 'ask:mac/w/q1']) hide(t, 'item', key);
    for (const id of ['my_post-1.png', 'shot_1.png', 'old_1', 'ask_pic']) {
      expect(await status(id), id).toBe(403);
      expect(await status(id, '?hidden=1'), id).toBe(200);
    }
    // p3 is not hidden and shows it, so the picture stays readable.
    expect(await status('shared_1.png')).toBe(200);
    hide(t, 'item', 'post:mac/w/p3');
    expect(await status('shared_1.png')).toBe(403);
  });
});
