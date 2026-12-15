// Check compatibility for sign-in, legacy CLI requests, imported asks, local token management and session updates.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { PostView } from '@humanctl/api';
import { commit, install, openDataFolder } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { DOC, tempDir, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('a refused page load', () => {
  it('serves the app\'s own page, and its files, so the page can say it is signed out', async () => {
    const dist = tempDir('web');
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>humanctl</title><script type="module" src="/assets/app.js"></script>');
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
    const t = testApp({ webDist: dist });
    const page = await t.app.request('/taste');
    expect(page.status).toBe(401);
    expect(page.headers.get('content-security-policy')).toMatch(/script-src 'nonce-/);
    expect(await page.text()).toMatch(/<script nonce="[^"]+" type="module" src="\/assets\/app\.js">/);
    const js = await t.app.request('/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toMatch(/javascript/);
    // The page's own API calls stay refused.
    expect((await t.app.request('/api/feed')).status).toBe(401);
    // Identify the signed-in email when it has no account so the person can switch accounts.
    const wrong = await t.app.request('/', { headers: t.asUser({ 'x-humanctl-email': 'someone@example.test' }) });
    expect(wrong.status).toBe(403);
    expect(await wrong.text()).toMatch(/<p>Sign-in needed: you are signed in as someone@example\.test, which has no account on this server/);
  });
});

describe('legacy CLI commands', () => {
  it('get the line naming the new CLI on routes both servers have, and on whoami, notes and /a/', async () => {
    const t = testApp();
    const today = { 'x-humanctl-client': 'cli', accept: 'application/json' };
    for (const p of ['/api/inbox?since=2026-12-01T00:00:00Z', '/api/stream', '/api/whoami', '/api/notes/mac/w/n1/ack', '/api/voice/0123456789abcdef01234567', '/a/mac/w/x/index.html']) {
      const r = await t.app.request(p, { headers: today });
      expect(r.status, p).toBe(426);
      expect(String((await body(r)).error), p).toMatch(/Update humanctl/);
    }
    // The page uses the current client header.
    expect((await t.app.request('/api/feed', { headers: t.asUser() })).status).toBe(200);
  });
});

describe('agent access to hidden posts and imported recommendations', () => {
  it('lets an agent read its own post after the person hid it', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: DOC });
    commit(t.folder.db, [{ type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'item', key: 'post:mac/w/p1', hidden: true } }]);
    expect((await t.req('GET', '/api/posts/mac/w/p1', t.asUser())).status).toBe(403);
    expect(await body(await t.req('GET', '/api/posts/mac/w/p1', t.asToken(token)))).toMatchObject({ id: 'p1', title: DOC.title });
  });

  it('marks an imported ask\'s option recommended only when its agent said so', async () => {
    const t = testApp();
    const ask = (id: string, recommendedBy?: string) => ({ type: 'ask.put' as const, ownerId: t.owner.userId, actor: 'machine:mac' as const, auth: 'legacy' as const, source: 'cli' as const, payload: {
      item: { type: 'ask', host: 'mac', workspace: 'w', id }, title: 'Which chart?', reason: 'Bars match the daily view', options: [{ id: 'bars', label: 'Bars', recommended: true }, { id: 'line', label: 'Line' }], ...(recommendedBy ? { recommendedBy } : {}), artifactIds: [],
    } });
    commit(t.folder.db, [ask('a1'), ask('a2', 'agent')]);
    const choices = async (id: string) => ((await body(await t.req('GET', `/api/posts/mac/w/${id}?kind=ask`, t.asUser()))).blocks as Json[]).find((b) => b.type === 'choices');
    expect(await choices('a1')).not.toHaveProperty('recommended');
    expect(await choices('a2')).toMatchObject({ recommended: 'bars', why: 'Bars match the daily view' });
    const noReason = ask('a3', 'agent');
    noReason.payload.reason = '';
    commit(t.folder.db, [noReason]);
    const token = await t.issue('mac', ['answers.read']);
    const post = PostView.parse(await body(await t.req('GET', '/api/posts/mac/w/a3?kind=ask', t.asToken(token))));
    expect(post.blocks[0]).toMatchObject({ recommended: 'bars' });
    expect(post.blocks[0]).not.toHaveProperty('why');
  });
});

describe('listing, changing scopes and revoking tokens on the server machine', () => {
  it('changes a token\'s scopes with one command and no reissue, and revokes by prefix or host', () => {
    const dir = tempDir('tok');
    const data = path.join(dir, 'data');
    const folder = openDataFolder(data);
    install(folder.db, { email: 'owner@example.test', name: 'Robin' });
    folder.db.close();
    const MAIN = path.join(import.meta.dirname, '..', 'src', 'main.ts');
    const run = (...args: string[]) => {
      const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN, ...args, '--data', data], { env: { PATH: process.env.PATH, HOME: dir }, encoding: 'utf8' });
      return { code: r.status, out: r.stdout ? JSON.parse(r.stdout) as Json : null, err: r.stderr };
    };
    const a = run('token', 'issue', '--host', 'mac').out!;
    expect(a.scopes).toEqual(['post', 'board.put', 'answers.read', 'feed.read']);
    run('token', 'issue', '--host', 'vm');
    expect((run('token', 'list').out!.tokens as Json[]).map((x) => x.host)).toEqual(['mac', 'vm']);
    const narrowed = run('token', 'scopes', String(a.prefix), '--scopes', 'answers.read');
    expect(narrowed.out).toMatchObject({ ok: true, tokens: [{ tokenId: a.tokenId, scopes: ['answers.read'] }] });
    expect(run('token', 'scopes', String(a.tokenId), '--scopes', 'nope').code).toBe(2);
    const revoked = run('token', 'revoke', 'vm');
    expect(revoked.out).toMatchObject({ ok: true, tokens: [{ host: 'vm' }] });
    expect(((revoked.out!.tokens as Json[])[0]!).revokedAt).not.toBeNull();
    expect(run('token', 'revoke', 'vm').code).toBe(2);
    expect((run('token', 'list').out!.tokens as Json[]).find((x) => x.host === 'mac')).toMatchObject({ revokedAt: null, scopes: ['answers.read'] });
  }, 60_000);
});

describe('a done post', () => {
  it('settles the same session\'s earlier review and blocked posts, and only those', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const review = { title: 'Look at the search bar', blocks: [{ type: 'review', text: 'On the phone' }] };
    await t.req('PUT', '/api/posts/mac/w/r1', t.asToken(token), { document: review, origin: { session: 's1', project: 'Taste board' } });
    await t.req('PUT', '/api/posts/mac/w/r2', t.asToken(token), { document: review, origin: { session: 's2' } });
    const done = { title: 'Merged and deployed', blocks: [{ type: 'text', text: 'Live at 3f2a1c0' }] };
    const r = await t.req('PUT', '/api/posts/mac/w/d1', t.asToken(token), { document: done, origin: { session: 's1' }, status: 'done' });
    expect(await body(r)).toMatchObject({ status: 'done', needsYou: false });
    expect((await body(await t.req('GET', '/api/posts/mac/w/r1', t.asUser()))).needsYou).toBe(false);
    expect((await body(await t.req('GET', '/api/posts/mac/w/r2', t.asUser()))).needsYou).toBe(true);
    // The sender's project name takes precedence over the repository.
    expect((await body(await t.req('GET', '/api/posts/mac/w/r1', t.asUser()))).origin).toMatchObject({ project: 'Taste board', session: 's1' });
    const bad = await t.req('PUT', '/api/posts/mac/w/d2', t.asToken(token), { document: review, status: 'done' });
    expect(bad.status).toBe(400);
  });
});
