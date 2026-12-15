// An agent token replaces its machine's entire cached digest without adding an event. A person can list every
// machine. Tokens can list only their own machine. `machines set` records its name.

import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { DOC, testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const session = (over: Json = {}): Json => ({ harness: 'claude-code', id: 's1', repo: '~/code/kiln', title: 'Fix the deploy', state: 'need', stateReason: 'asked a question', tier: 'hot', lastActiveMs: Date.UTC(2026, 11, 2, 9), contextPct: 41, costUSD: 1.5, model: 'claude-opus-5-5', ...over });

describe('session digests', () => {
  it('stores the newest digest per machine, replaced whole, outside the event log', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const events = (): number => Number((t.folder.db.prepare('SELECT COUNT(*) n FROM events').get() as Json).n);
    const before = events();
    const put = await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [session(), session({ id: 's2', state: 'work', title: 'x'.repeat(300) })], titles: true, origin: { harness: 'claude-code' } });
    expect(put.status).toBe(200);
    expect(await body(put)).toMatchObject({ ok: true, host: 'mac', sessions: 2, titles: true });
    expect(events()).toBe(before);

    const list = await body(await t.req('GET', '/api/machines', t.asUser()));
    const mac = (list.machines as Json[]).find((m) => m.host === 'mac')!;
    expect(mac).toMatchObject({ name: null, color: null, digest: { needsYou: 1, working: 1, titles: true } });
    const sessions = (mac.digest as Json).sessions as Json[];
    expect(sessions[0]).toEqual(session());
    expect(String(sessions[1]!.title)).toHaveLength(120);

    await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [session({ id: 's9', state: 'idle' })], titles: false });
    const again = (await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[];
    expect((again[0]!.digest as Json)).toMatchObject({ needsYou: 0, working: 0, titles: false, sessions: [{ id: 's9', title: '', stateReason: '' }] });
  });

  it("applies defaults, the epoch bound and a 200-session limit, honors supplied counts and excludes archived sessions", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const many = Array.from({ length: 205 }, (_, i) => ({ id: `s${i}`, state: 'need', tier: i === 0 ? 'archived' : 'hot' }));
    await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [{ lastActiveMs: 9e15, junk: 'dropped' }, ...many] });
    const d = ((await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[])[0]!.digest as Json;
    const s = d.sessions as Json[];
    expect(s).toHaveLength(200);
    expect(s[0]).toEqual({ harness: 'unknown', id: '', repo: '', title: '', state: 'idle', stateReason: '', tier: 'hot', lastActiveMs: 0, contextPct: null, costUSD: null });
    expect(d).toMatchObject({ needsYou: 198, working: 0, titles: true });
    await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [], needsYou: 3, working: 4 });
    const d2 = ((await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[])[0]!.digest as Json;
    expect(d2).toMatchObject({ needsYou: 3, working: 4, sessions: [] });
  });

  it('allows only a token with post access on that host to clear the cached summary', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const path = '/api/machines/mac/digest';
    await t.req('PUT', path, t.asToken(token), { sessions: [session()] });
    for (const headers of [t.asUser(), t.asToken(await t.issue('studio')), t.asToken(await t.issue('mac', ['answers.read']))]) {
      expect((await t.req('DELETE', path, headers)).status).toBe(403);
    }
    const list = async (): Promise<Json[]> => (await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[];
    expect((await list())[0]?.digest).toBeTruthy();
    expect((await t.req('DELETE', path, t.asToken(token))).status).toBe(200);
    expect((await list()).some((m) => m.digest)).toBe(false);
  });

  it('takes a digest only from the machine it names, and only from a token', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    expect((await t.req('PUT', '/api/machines/studio/digest', t.asToken(token), { sessions: [] })).status).toBe(403);
    expect((await t.req('PUT', '/api/machines/mac/digest', t.asUser(), { sessions: [] })).status).toBe(403);
    const readOnly = await t.issue('mac', ['answers.read']);
    expect((await t.req('PUT', '/api/machines/mac/digest', t.asToken(readOnly), { sessions: [] })).status).toBe(403);
  });

  it("accepts a remote machine's digest on the token listener", async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const ingest = createApp(t.deps, { listener: 'token' });
    const put = (headers: Record<string, string>) => ingest.request('/api/machines/mac/digest', { method: 'PUT', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ sessions: [session()] }) });
    expect((await put(t.asToken(token))).status).toBe(200);
    expect((await put({ 'x-humanctl-client': 'page' })).status).toBe(401);
    expect(((await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[])[0]).toMatchObject({ host: 'mac', digest: { needsYou: 1 } });
  });

  it('accepts digests up to 1 MB and rejects larger ones', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    // 700 KB: over the 512 KB every other JSON route takes, under the digest's 1 MB. The title is cut to 120.
    const ok = await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [session({ title: 't'.repeat(700_000) })] });
    expect(ok.status).toBe(200);
    expect((await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(token), { document: { ...DOC, title: 't'.repeat(700_000) } })).status).toBe(413);
    const over = await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [session({ title: 'x'.repeat(1_100_000) })] });
    expect(over.status).toBe(413);
  });
});

describe('machines', () => {
  it('lists every machine that posted, pushed or has a name, by host, never hub or github', async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    const gh = await t.issue('github');
    await t.req('PUT', '/api/posts/mac/kiln/p1', t.asToken(mac), { document: DOC });
    await t.req('PUT', '/api/posts/github/kiln/p2', t.asToken(gh), { document: DOC });
    const studio = await t.issue('desk');
    await t.req('PUT', '/api/machines/desk/digest', t.asToken(studio), { sessions: [] });
    await t.req('PATCH', '/api/machines/studio', t.asUser(), { name: 'Studio' });
    const list = (await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[];
    expect(list.map((m) => m.host)).toEqual(['desk', 'mac', 'studio']);
    expect(list.map((m) => m.digest === null)).toEqual([false, true, true]);
  });

  it('a token reads and names its own machine only', async () => {
    const t = testApp();
    const mac = await t.issue('mac', ['post', 'feed.read']);
    const studio = await t.issue('studio');
    await t.req('PUT', '/api/machines/studio/digest', t.asToken(studio), { sessions: [] });
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(mac), { document: DOC });
    expect(((await body(await t.req('GET', '/api/machines', t.asToken(mac)))).machines as Json[]).map((m) => m.host)).toEqual(['mac']);
    expect((await t.req('PATCH', '/api/machines/studio', t.asToken(mac), { name: 'Cloud' })).status).toBe(403);
    const set = await t.req('PATCH', '/api/machines/mac', t.asToken(mac), { name: '  My   Mac ', color: 'indigo' });
    expect(set.status).toBe(200);
    expect(await body(set)).toMatchObject({ host: 'mac', name: 'My Mac', color: 'indigo' });
    // A token without feed.read cannot list.
    const postOnly = await t.issue('mac', ['post']);
    expect((await t.req('GET', '/api/machines', t.asToken(postOnly))).status).toBe(403);
  });

  it('updates supplied fields, clears empty ones and omits a machine with no fields', async () => {
    const t = testApp();
    const row = () => t.folder.db.prepare("SELECT name, color FROM machines WHERE host = 'mac'").get();
    expect((await t.req('PATCH', '/api/machines/mac', t.asUser(), { name: 'Mac', color: 'teal' })).status).toBe(200);
    expect(row()).toMatchObject({ name: 'Mac', color: 'teal' });
    await t.req('PATCH', '/api/machines/mac', t.asUser(), { color: 'brown' });
    expect(row()).toMatchObject({ name: 'Mac', color: 'brown' });
    await t.req('PATCH', '/api/machines/mac', t.asUser(), { name: '' });
    expect(row()).toMatchObject({ name: null, color: 'brown' });
    await t.req('PATCH', '/api/machines/mac', t.asUser(), { color: '' });
    expect(row()).toBeUndefined();
    const ev = t.folder.db.prepare("SELECT type, actor, auth FROM events WHERE type = 'machine.set' ORDER BY seq").all();
    expect(ev).toHaveLength(4);
    expect(ev[0]).toMatchObject({ auth: 'proxy' });
  });

  it('refuses a long name, an unknown color, nothing to set, and hub or github', async () => {
    const t = testApp();
    expect((await t.req('PATCH', '/api/machines/mac', t.asUser(), { name: 'x'.repeat(25) })).status).toBe(400);
    expect((await t.req('PATCH', '/api/machines/mac', t.asUser(), { color: 'green' })).status).toBe(400);
    expect((await t.req('PATCH', '/api/machines/mac', t.asUser(), {})).status).toBe(400);
    expect((await t.req('PATCH', '/api/machines/hub', t.asUser(), { name: 'Me' })).status).toBe(400);
    expect((await t.req('PATCH', '/api/machines/github', t.asUser(), { name: 'GH' })).status).toBe(400);
  });

  it("names the machine on that machine's posts", async () => {
    const t = testApp();
    const mac = await t.issue('mac');
    await t.req('PUT', '/api/posts/mac/w/p1', t.asToken(mac), { document: DOC });
    await t.req('PATCH', '/api/machines/mac', t.asUser(), { name: 'Mac', color: 'indigo' });
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect((feed.items as Json[])[0]).toMatchObject({ machine: { name: 'Mac', color: 'indigo' } });
  });
});

describe('sessions from hidden sources', () => {
  // The owner hides private projects before sharing the screen. Sessions use the feed's rules (reads/hidden.ts).
  const rule = (t: ReturnType<typeof testApp>, match: Json): void => {
    const key = Object.entries(match).map(([k, v]) => `${k}=${String(v)}`).join('|');
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'source', ?, ?, 1, ?)").run(t.owner.userId, key, JSON.stringify(match), new Date().toISOString());
  };

  it('leaves out a session in a hidden repo, takes the counts again, and shows it only under ?hidden=1 to the person', async () => {
    const t = testApp();
    const token = await t.issue('mac', ['post', 'feed.read']);
    await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [
      session({ id: 'p1', repo: '~/code/personal', title: 'Plan the anniversary trip', state: 'need' }),
      session({ id: 'p2', repo: 'personal', title: 'Gift list', state: 'work' }),
      session({ id: 'w1', repo: '~/code/kiln', title: 'Fix the deploy', state: 'work' }),
    ], needsYou: 1, working: 2 });
    rule(t, { repo: 'personal' });

    const plain = await body(await t.req('GET', '/api/machines', t.asUser()));
    const d = (plain.machines as Json[])[0]!.digest as Json;
    expect((d.sessions as Json[]).map((x) => x.id)).toEqual(['w1']);
    expect(d).toMatchObject({ needsYou: 0, working: 1 });
    expect(JSON.stringify(plain)).not.toContain('anniversary');
    expect(JSON.stringify(plain)).not.toContain('Gift list');

    const shown = (((await body(await t.req('GET', '/api/machines?hidden=1', t.asUser()))).machines as Json[])[0]!.digest as Json);
    expect((shown.sessions as Json[]).map((x) => [x.id, x.hidden ?? false])).toEqual([['p1', true], ['p2', true], ['w1', false]]);
    expect(shown).toMatchObject({ needsYou: 1, working: 2 });

    // A token's ?hidden=1 is ignored.
    const tok = ((await body(await t.req('GET', '/api/machines?hidden=1', t.asToken(token)))).machines as Json[])[0]!.digest as Json;
    expect((tok.sessions as Json[]).map((x) => x.id)).toEqual(['w1']);
  });

  it('matches a rule on harness, and every field a rule names', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [
      session({ id: 'c1', harness: 'codex', repo: '~/code/kiln' }),
      session({ id: 'c2', harness: 'codex', repo: '~/code/orchard' }),
      session({ id: 'k1', harness: 'claude-code', repo: '~/code/kiln' }),
    ] });
    rule(t, { harness: 'codex', repo: 'kiln' });
    const d = ((await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[])[0]!.digest as Json;
    expect((d.sessions as Json[]).map((x) => x.id)).toEqual(['c2', 'k1']);
  });

  it("takes a rule on Claude Code under either name: claude (the new CLI's posts) and claude-code (the reader)", async () => {
    for (const [ruleName, kept] of [['claude', ['x1']], ['claude-code', ['x1']]] as const) {
      const t = testApp();
      const token = await t.issue('mac');
      await t.req('PUT', '/api/machines/mac/digest', t.asToken(token), { sessions: [
        session({ id: 'k1', harness: 'claude-code' }),
        session({ id: 'k2', harness: 'claude' }),
        session({ id: 'x1', harness: 'codex' }),
      ] });
      rule(t, { harness: ruleName });
      const d = ((await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[])[0]!.digest as Json;
      expect((d.sessions as Json[]).map((x) => x.id), ruleName).toEqual(kept);
    }
  });

  it('omits a hidden host\'s machine unless ?hidden=1 is set', async () => {
    const t = testApp();
    for (const host of ['mac', 'studio']) {
      const token = await t.issue(host);
      await t.req('PUT', `/api/machines/${host}/digest`, t.asToken(token), { sessions: [session()] });
    }
    rule(t, { host: 'studio' });
    expect(((await body(await t.req('GET', '/api/machines', t.asUser()))).machines as Json[]).map((m) => m.host)).toEqual(['mac']);
    expect(((await body(await t.req('GET', '/api/machines?hidden=1', t.asUser()))).machines as Json[]).map((m) => m.host)).toEqual(['mac', 'studio']);
  });
});
