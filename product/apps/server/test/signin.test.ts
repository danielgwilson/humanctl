// Who a request is: agent tokens and proxy sign-in, and every way in that is refused.

import { describe, expect, it } from 'vitest';

import { setSetting } from '@humanctl/db';

import { testApp } from './helpers.ts';

describe('sign-in', () => {
  it('takes the proxy email only together with the proxy secret', async () => {
    const t = testApp();
    const me = (h: Record<string, string>) => t.req('GET', '/api/me', h);
    expect((await me(t.asUser())).status).toBe(200);
    expect(await (await me(t.asUser())).json()).toMatchObject({ kind: 'user', email: 'owner@example.test', voterId: 'robin', auth: 'proxy' });
    expect((await me({ 'x-humanctl-email': 'owner@example.test' })).status).toBe(401);
    expect((await me(t.asUser({ 'x-humanctl-proxy-secret': 'wrong' }))).status).toBe(401);
    expect((await me(t.asUser({ 'x-humanctl-email': 'stranger@example.test' }))).status).toBe(403);
    expect((await me(t.asUser({ 'x-humanctl-email': 'OWNER@Example.test' }))).status).toBe(200);
    expect((await me({})).status).toBe(401);
  });

  it('adds an unknown email as a member only when settings say so', async () => {
    const t = testApp();
    setSetting(t.folder.db, 'proxy_new_users', 'member');
    const r = await t.req('GET', '/api/me', t.asUser({ 'x-humanctl-email': 'guest@example.test', 'x-humanctl-name': 'Guest' }));
    expect(r.status).toBe(200);
    expect(t.folder.db.prepare(`SELECT added_via, name FROM users WHERE email = 'guest@example.test'`).get()).toEqual({ added_via: 'proxy', name: 'Guest' });
  });

  it('turns proxy sign-in off when the server has no secret', async () => {
    const t = testApp();
    t.deps.cfg.proxySecret = null;
    const r = await t.req('GET', '/api/me', t.asUser());
    expect(r.status).toBe(401);
    expect(((await r.json()) as { error: string }).error).toMatch(/HUMANCTL_PROXY_SECRET/);
  });

  it('takes a token by its digest, refuses a revoked one, and never falls back to the proxy', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect(await (await t.req('GET', '/api/me', t.asToken(token))).json()).toMatchObject({ kind: 'token', host: 'mac', auth: 'token', scopes: ['post', 'board.put', 'answers.read', 'feed.read'] });
    expect(t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens WHERE token_sha256 LIKE ?').get('hct_%')?.n).toBe(0);
    // A token one hex digit off, never equal to the real one, sent with valid proxy headers beside it.
    const wrong = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`;
    expect(wrong).not.toBe(token);
    const bad = await t.req('GET', '/api/me', t.asToken(wrong, t.asUser()));
    expect(bad.status).toBe(401);
    const list = (await (await t.req('GET', '/api/tokens', t.asUser())).json()) as { tokens: { tokenId: string }[] };
    await t.req('DELETE', `/api/tokens/${list.tokens[0]!.tokenId}`, t.asUser());
    const after = await t.req('GET', '/api/me', t.asToken(token));
    expect(after.status).toBe(401);
    expect(((await after.json()) as { error: string }).error).toMatch(/revoked/);
  });

  it('changes a token\'s scopes on the server, with no reissue', async () => {
    const t = testApp();
    const token = await t.issue('mac', ['answers.read']);
    const put = () => t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: { title: 'Hello there', blocks: [{ type: 'text', text: 'x' }] } });
    expect((await put()).status).toBe(403);
    const { tokens } = (await (await t.req('GET', '/api/tokens', t.asUser())).json()) as { tokens: { tokenId: string }[] };
    expect((await t.req('PATCH', `/api/tokens/${tokens[0]!.tokenId}`, t.asUser(), { scopes: ['post', 'answers.read'] })).status).toBe(200);
    expect((await put()).status).toBe(200);
  });

  it('takes a person\'s write only from the same origin, a typed address, or a client that is not a browser', async () => {
    const t = testApp();
    const write = (site?: string) => t.req('POST', '/api/tokens', t.asUser(site ? { 'sec-fetch-site': site } : {}), { host: 'mac' });
    expect((await write('cross-site')).status).toBe(403);
    expect((await write('same-site')).status).toBe(403);
    expect((await write('something-new')).status).toBe(403);
    expect((await write('same-origin')).status).toBe(201);
    expect((await write('none')).status).toBe(201);
    expect((await write()).status).toBe(201);
    expect((await t.req('GET', '/api/tokens', t.asUser({ 'sec-fetch-site': 'cross-site' }))).status).toBe(200);
  });
});
