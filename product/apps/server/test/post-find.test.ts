// GET /api/hosts/{host}/posts/{postId} lists the folders on a host containing the given post id.

import { describe, expect, it } from 'vitest';

import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('post find', () => {
  it('lists each folder of the host with the id, and nothing for an unknown id or another host', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const other = await t.issue('pc');
    for (const w of ['b-folder', 'a-folder']) expect((await t.req('PUT', `/api/posts/mac/${w}/same`, t.asToken(mac), { document: DOC })).status).toBe(200);
    expect((await t.req('PUT', '/api/posts/mac/a-folder/different', t.asToken(mac), { document: DOC })).status).toBe(200);
    expect((await t.req('PUT', '/api/posts/pc/c-folder/same', t.asToken(other), { document: DOC })).status).toBe(200);

    const found = await t.req('GET', '/api/hosts/mac/posts/same', t.asToken(mac));
    expect(found.status).toBe(200);
    expect(await body(found)).toEqual({ matches: [{ workspace: 'a-folder', kind: 'post' }, { workspace: 'b-folder', kind: 'post' }] });
    expect(await body(await t.req('GET', '/api/hosts/mac/posts/ghost', t.asToken(mac)))).toEqual({ matches: [] });
    // A token sees only its own host; the person sees any.
    expect((await t.req('GET', '/api/hosts/pc/posts/same', t.asToken(mac))).status).toBe(403);
    expect(await body(await t.req('GET', '/api/hosts/pc/posts/same', t.asUser()))).toEqual({ matches: [{ workspace: 'c-folder', kind: 'post' }] });
  });
});
