// humanctl login's device link (routes/link.ts): start and poll with no credential on either listener, the person's
// Allow or Deny on the main listener, the token handed over once, expiry, the rate limit, a token kept out, and
// logout's self-revoke.

import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import fs from 'node:fs';
import path from 'node:path';

import { LinkStore, LINK_PENDING_MAX, LINK_STARTS_PER_MIN, LINKS_FILE } from '../src/link-store.ts';
import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const CLI = { 'x-humanctl-client': 'cli/0.1.0 wire/1' };

function setup() {
  const t = testApp();
  let now = Date.UTC(2026, 11, 3, 15, 0, 0);
  t.deps.links = new LinkStore(() => now);
  const tok = createApp(t.deps, { listener: 'token' });
  const onTok = (method: string, p: string, headers: Record<string, string>, b?: unknown) =>
    tok.request(p, { method, headers: { ...headers, ...(b !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(b !== undefined ? { body: JSON.stringify(b) } : {}) });
  const start = async (b: Json = { host: 'laptop', label: 'laptop agents', harness: 'claude-code' }) => body(await onTok('POST', '/api/link/start', CLI, b));
  const poll = (poll: unknown) => onTok('POST', '/api/link/poll', CLI, { poll });
  const ackPoll = (poll: unknown) => onTok('POST', '/api/link/poll', CLI, { poll, ack: true });
  return { ...t, tok, onTok, start, poll, ackPoll, advance: (s: number) => { now += s * 1000; } };
}

describe('humanctl login (device link)', () => {
  it('starts with no credential, shows the person the machine, and hands the token over once on Allow', async () => {
    const t = setup();
    const s = await t.start();
    expect(s).toMatchObject({ ok: true, code: expect.stringMatching(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/), interval: 2, expiresIn: 3600 });
    expect(String(s.url)).toMatch(new RegExp(`/link/${String(s.code)}$`));
    expect((await body(await t.poll(s.poll))).status).toBe('pending');
    // The page's read: the machine, its label and harness, what the token may do; any case of the code.
    const view = await body(await t.req('GET', `/api/link/${String(s.code).toLowerCase()}`, t.asUser()));
    expect(view).toMatchObject({ code: s.code, host: 'laptop', label: 'laptop agents', harness: 'claude-code', scopes: ['post', 'board.put', 'answers.read', 'feed.read'], status: 'pending' });
    const tokensBefore = (t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens').get() as { n: number }).n;
    expect((await body(await t.req('POST', `/api/link/${String(s.code)}/allow`, t.asUser()))).status).toBe('allowed');
    // No token exists until the machine collects it.
    expect((t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens').get() as { n: number }).n).toBe(tokensBefore);
    const got = await body(await t.poll(s.poll));
    expect(got).toMatchObject({ ok: true, status: 'linked', host: 'laptop', scopes: ['post', 'board.put', 'answers.read', 'feed.read'] });
    const token = String(got.token);
    expect(token).toMatch(/^hct_[0-9a-f]{48}$/);
    // Issued as the person who allowed it, under the label the machine gave.
    const row = t.folder.db.prepare("SELECT host, label FROM agent_tokens WHERE prefix = ?").get(token.slice(0, 10));
    expect(row).toEqual({ host: 'laptop', label: 'laptop agents' });
    expect(t.folder.db.prepare("SELECT actor FROM events WHERE type = 'token.issue' ORDER BY seq DESC LIMIT 1").get()).toEqual({ actor: `user:${t.owner.userId}` });
    // The token works on the token listener as that host.
    expect(await body(await t.onTok('GET', '/api/me', t.asToken(token)))).toMatchObject({ kind: 'token', host: 'laptop' });
    // The machine says it stored the token (ack): the link is spent, so a later poll and the page find nothing.
    expect(await body(await t.ackPoll(s.poll))).toEqual({ ok: true, status: 'linked', host: 'laptop' });
    expect((await t.poll(s.poll)).status).toBe(404);
    expect((await t.req('GET', `/api/link/${String(s.code)}`, t.asUser())).status).toBe(404);
  });

  it('issues nothing on Deny, and a later Allow does not change it', async () => {
    const t = setup();
    const s = await t.start({ host: 'pc' });
    expect((await body(await t.req('POST', `/api/link/${String(s.code)}/deny`, t.asUser()))).status).toBe('denied');
    expect((await body(await t.req('POST', `/api/link/${String(s.code)}/allow`, t.asUser()))).status).toBe('denied');
    expect(await body(await t.poll(s.poll))).toEqual({ ok: true, status: 'denied' });
    expect((t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens').get() as { n: number }).n).toBe(0);
    // The label defaults to "<harness> on <host>".
    expect(await body(await t.req('GET', `/api/link/${String(s.code)}`, t.asUser()))).toMatchObject({ label: 'agents on pc', harness: null });
  });

  it('expires a link after an hour: the poll, the page and Allow find nothing', async () => {
    const t = setup();
    const s = await t.start();
    t.advance(3599);
    expect((await body(await t.poll(s.poll))).status).toBe('pending');
    t.advance(2);
    expect((await t.poll(s.poll)).status).toBe(404);
    expect((await t.req('GET', `/api/link/${String(s.code)}`, t.asUser())).status).toBe(404);
    expect((await t.req('POST', `/api/link/${String(s.code)}/allow`, t.asUser())).status).toBe(404);
    expect((t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens').get() as { n: number }).n).toBe(0);
  });

  it('keeps a token off the link page and its routes, on both listeners', async () => {
    const t = setup();
    const own = await t.issue('mac');
    const s = await t.start();
    for (const [m, p] of [['GET', `/api/link/${String(s.code)}`], ['POST', `/api/link/${String(s.code)}/allow`], ['POST', `/api/link/${String(s.code)}/deny`]] as const) {
      expect((await t.req(m, p, t.asToken(own))).status, `${m} ${p} main`).toBe(403);
      expect((await t.onTok(m, p, t.asToken(own))).status, `${m} ${p} token listener`).toBe(403);
    }
    expect((await body(await t.req('GET', `/api/link/${String(s.code)}`, t.asUser()))).status).toBe('pending');
    // The page itself: a token is refused; the token listener serves no page at all.
    expect((await t.req('GET', `/link/${String(s.code)}`, t.asToken(own))).status).toBe(403);
    expect((await t.onTok('GET', `/link/${String(s.code)}`, t.asToken(own))).status).toBe(404);
    // Proxy sign-in headers count for nothing on the token listener.
    expect((await t.onTok('POST', `/api/link/${String(s.code)}/allow`, t.asUser())).status).toBe(401);
  });

  it('refuses a bad start, and limits how many are asked for a minute', async () => {
    const t = setup();
    expect((await t.onTok('POST', '/api/link/start', CLI, { host: 'Not A Host' })).status).toBe(400);
    expect((await t.onTok('POST', '/api/link/start', CLI, { host: 'a', token: 'x' })).status).toBe(400);
    expect((await t.poll('nope')).status).toBe(404);
    for (let i = 0; i < LINK_STARTS_PER_MIN; i += 1) await t.start({ host: `h${i}` });
    expect((await t.onTok('POST', '/api/link/start', CLI, { host: 'one-more' })).status).toBe(429);
    t.advance(61);
    expect((await t.onTok('POST', '/api/link/start', CLI, { host: 'one-more' })).status).toBe(200);
  });

  it("logs out: a token revokes itself; the person cannot use that route; Settings shows each token's last use", async () => {
    const t = setup();
    const token = await t.issue('laptop');
    expect((await t.onTok('GET', '/api/inbox', t.asToken(token))).status).toBe(200);
    const listed = (await body(await t.req('GET', '/api/tokens', t.asUser()))).tokens as Json[];
    expect(listed[0]!.lastUsedAt).toEqual(expect.any(String));
    expect((await t.req('DELETE', '/api/me/token', t.asUser())).status).toBe(403);
    const out = await body(await t.onTok('DELETE', '/api/me/token', t.asToken(token)));
    expect(out).toMatchObject({ host: 'laptop', revokedAt: expect.any(String) });
    expect((await t.onTok('GET', '/api/me', t.asToken(token))).status).toBe(401);
  });

  it('shows the owner the link\'s source address and active tokens for that host', async () => {
    const t = setup();
    const own = await t.issue('laptop', ['post', 'answers.read']);
    expect((await t.onTok('GET', '/api/inbox', t.asToken(own))).status).toBe(200);
    const s = (await (await t.tok.request('/api/link/start', { method: 'POST', headers: { ...CLI, 'content-type': 'application/json' }, body: JSON.stringify({ host: 'laptop' }) }, { incoming: { socket: { remoteAddress: '::ffff:100.64.1.2' } } })).json()) as Json;
    const view = await body(await t.req('GET', `/api/link/${String(s.code)}`, t.asUser()));
    expect(view).toMatchObject({ host: 'laptop', from: '100.64.1.2', existing: [{ label: null, lastUsedAt: expect.any(String) }] });
    // Another host has none; a start through app.request has no socket, so no address.
    const other = await t.start({ host: 'fresh-box' });
    expect(await body(await t.req('GET', `/api/link/${String(other.code)}`, t.asUser()))).toMatchObject({ from: null, existing: [] });
  });

  it('omits machines hidden by source rules from the token list unless ?hidden=1 is set', async () => {
    const t = setup();
    await t.issue('secret-box');
    await t.issue('laptop');
    expect((await t.req('POST', '/api/hidden', t.asUser(), { scope: 'source', match: { host: 'secret-box' } })).status).toBe(200);
    const hosts = async (q: string): Promise<string[]> => ((await body(await t.req('GET', `/api/tokens${q}`, t.asUser()))).tokens as Json[]).map((x) => String(x.host)).sort();
    expect(await hosts('')).toEqual(['laptop']);
    expect(await hosts('?hidden=1')).toEqual(['laptop', 'secret-box']);
  });

  it('limits starts and pending links by network address so one caller cannot block another', async () => {
    const t = setup();
    const from = (addr: string, host: string) => t.tok.request('/api/link/start', { method: 'POST', headers: { ...CLI, 'content-type': 'application/json' }, body: JSON.stringify({ host }) }, { incoming: { socket: { remoteAddress: addr } } });
    for (let i = 0; i < LINK_STARTS_PER_MIN; i += 1) expect((await from('100.64.9.9', `noisy${i}`)).status).toBe(200);
    expect((await from('100.64.9.9', 'noisy-more')).status).toBe(429);
    // The owner's machine can still start a link from a different address.
    expect((await from('100.64.1.2', 'macbook')).status).toBe(200);
    // Waiting links count per address too: a minute later the noisy address may start again, up to its own cap.
    t.advance(61);
    for (let i = LINK_STARTS_PER_MIN; i < LINK_PENDING_MAX; i += 1) {
      if (i % LINK_STARTS_PER_MIN === 0 && i > LINK_STARTS_PER_MIN) t.advance(61);
      expect((await from('100.64.9.9', `noisy${i}`)).status, `start ${i}`).toBe(200);
    }
    t.advance(61);
    expect((await from('100.64.9.9', 'noisy-cap')).status).toBe(429);
    expect((await from('100.64.1.2', 'macbook-2')).status).toBe(200);
  });

  it('keeps a waiting link across a restart: a new store reads the file, Allow and the poll still work, and the file holds no secret', async () => {
    const t = setup();
    const file = path.join(t.folder.dir, LINKS_FILE);
    t.deps.links = new LinkStore(Date.now, file);
    const s = await t.start({ host: 'macbook', label: 'mac agents', harness: 'claude-code' });
    const kept = fs.readFileSync(file, 'utf8');
    expect(kept).toContain(String(s.code));
    expect(kept).not.toContain(String(s.poll));
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('600');
    // The restart: the server builds its store again from the data folder.
    t.deps.links = new LinkStore(Date.now, file);
    expect(await body(await t.req('GET', `/api/link/${String(s.code)}`, t.asUser()))).toMatchObject({ host: 'macbook', label: 'mac agents', status: 'pending' });
    expect((await body(await t.req('POST', `/api/link/${String(s.code)}/allow`, t.asUser()))).status).toBe('allowed');
    // Allowed, then another restart before the machine polls: the Allow (and who gave it) is kept.
    t.deps.links = new LinkStore(Date.now, file);
    const got = await body(await t.poll(s.poll));
    expect(got).toMatchObject({ status: 'linked', host: 'macbook' });
    expect(String(got.token)).toMatch(/^hct_[0-9a-f]{48}$/);
    expect(t.folder.db.prepare("SELECT actor FROM events WHERE type = 'token.issue' ORDER BY seq DESC LIMIT 1").get()).toEqual({ actor: `user:${t.owner.userId}` });
    expect(fs.readFileSync(file, 'utf8')).not.toContain(String(got.token));
    // Acknowledged: gone from the file, and a later restart does not bring it back.
    expect((await t.ackPoll(s.poll)).status).toBe(200);
    t.deps.links = new LinkStore(Date.now, file);
    expect((await t.poll(s.poll)).status).toBe(404);
  });

  const live = (t: ReturnType<typeof setup>): number => (t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens WHERE revoked_at IS NULL').get() as { n: number }).n;
  const allowed = async (t: ReturnType<typeof setup>) => {
    const s = await t.start();
    await t.req('POST', `/api/link/${String(s.code)}/allow`, t.asUser());
    return s;
  };

  it('answers a retried poll with the same token and leaves no orphan (the first answer was lost)', async () => {
    const t = setup();
    const s = await allowed(t);
    const first = await body(await t.poll(s.poll));
    const retry = await body(await t.poll(s.poll));
    expect(retry).toEqual(first);
    expect(live(t)).toBe(1);
    expect((t.folder.db.prepare('SELECT COUNT(*) AS n FROM agent_tokens').get() as { n: number }).n).toBe(1);
    // Past the grace window the link is gone, and so is the token's plaintext.
    t.advance(121);
    expect((await t.poll(s.poll)).status).toBe(404);
    expect(live(t)).toBe(1);
  });

  it('after a restart inside the grace window, revokes the first token and issues one: still one live token', async () => {
    const t = setup();
    const file = path.join(t.folder.dir, LINKS_FILE);
    t.deps.links = new LinkStore(Date.now, file);
    const s = await allowed(t);
    const first = await body(await t.poll(s.poll));
    expect(fs.readFileSync(file, 'utf8')).not.toContain(String(first.token));
    t.deps.links = new LinkStore(Date.now, file);
    const retry = await body(await t.poll(s.poll));
    expect(retry.status).toBe('linked');
    expect(retry.token).not.toBe(first.token);
    expect(live(t)).toBe(1);
    expect((await t.onTok('GET', '/api/me', t.asToken(String(first.token)))).status).toBe(401);
    expect((await t.onTok('GET', '/api/me', t.asToken(String(retry.token)))).status).toBe(200);
  });

  it('keeps 404 for a poll secret it never issued, and does not keep an allowed link that has no one to issue as', async () => {
    const t = setup();
    expect((await t.poll('never-issued')).status).toBe(404);
    const file = path.join(t.folder.dir, LINKS_FILE);
    t.deps.links = new LinkStore(Date.now, file);
    const s = await t.start();
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { links: Json[] };
    saved.links[0]!.status = 'allowed';
    fs.writeFileSync(file, JSON.stringify(saved));
    t.deps.links = new LinkStore(Date.now, file);
    expect((await t.poll(s.poll)).status).toBe(404);
  });
});
