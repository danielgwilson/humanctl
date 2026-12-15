// A software authenticator signs WebAuthn responses with a P-256 key for localhost. Exercise passkey setup, unlock
// and lock removal. Check that the gate requires a live unlock token for protected browser requests.

import crypto from 'node:crypto';
import fs from 'node:fs';

import { commit, type J } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { createHiddenLock, importLock, LOCK_FILE } from '../src/lock/hidden-lock.ts';
import { tempDir, testApp } from './helpers.ts';

function cbor(v: unknown): Buffer {
  const head = (major: number, n: number): Buffer => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === 'string') { const b = Buffer.from(v, 'utf8'); return Buffer.concat([head(3, b.length), b]); }
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  throw new Error('not encoded here');
}
const u = (b: Buffer): string => b.toString('base64url');
const sha = (b: Buffer | string): Buffer => crypto.createHash('sha256').update(b).digest();

function device(rpId: string) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const credId = crypto.randomBytes(16);
  let counter = 0;
  const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
  const head = (flags: number, n: number): Buffer => { const c = Buffer.alloc(4); c.writeUInt32BE(n); return Buffer.concat([sha(rpId), Buffer.from([flags]), c]); };
  const client = (type: string, challenge: string, origin: string): Buffer => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }), 'utf8');
  const origin = `http://${rpId}:8765`;
  return {
    id: u(credId),
    create: (challenge: string, o: { flags?: number } = {}): Record<string, string> => {
      const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
      const authData = Buffer.concat([head(o.flags ?? 0x45, 0), Buffer.alloc(16), len, credId, cose]);
      return { id: u(credId), clientDataJSON: u(client('webauthn.create', challenge, origin)), attestationObject: u(cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))), label: 'Test phone · Safari' };
    },
    get: (challenge: string, o: { flags?: number; counter?: number; badSig?: boolean; origin?: string } = {}): Record<string, string> => {
      counter = o.counter ?? counter + 1;
      const authData = head(o.flags ?? 0x05, counter);
      const cd = client('webauthn.get', challenge, o.origin ?? origin);
      const sig = crypto.sign('sha256', Buffer.concat([authData, sha(cd)]), privateKey);
      if (o.badSig) sig[sig.length - 1] = sig[sig.length - 1]! ^ 1;
      return { id: u(credId), clientDataJSON: u(cd), authenticatorData: u(authData), signature: u(sig) };
    },
  };
}

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

describe('the lock itself', () => {
  it('makes a passkey with user verification; a signature gives a token; each challenge is good once', () => {
    let t = 1_000_000;
    const dir = tempDir('lock');
    const lock = createHiddenLock({ dir, now: () => t });
    const dev = device('localhost');
    expect(lock.isOn()).toBe(false);
    // Without user verification (flags 0x41: present, no verified) the passkey is refused.
    expect(lock.register('localhost', dev.create(lock.challenge('setup', 'localhost'), { flags: 0x41 }))).toMatchObject({ ok: false, status: 401 });
    const made = lock.register('localhost', dev.create(lock.challenge('setup', 'localhost')));
    expect(made).toMatchObject({ ok: true, label: 'Test phone · Safari' });
    expect(lock.isOn()).toBe(true);
    expect((fs.statSync(`${dir}/${LOCK_FILE}`).mode & 0o777).toString(8)).toBe('600');
    const ch = lock.challenge('unlock', 'localhost');
    const r = lock.unlock('localhost', dev.get(ch));
    expect(r.ok).toBe(true);
    // The same challenge again, a bad signature, another host's origin, a counter that goes back.
    expect(lock.unlock('localhost', dev.get(ch))).toMatchObject({ ok: false, status: 401 });
    expect(lock.unlock('localhost', dev.get(lock.challenge('unlock', 'localhost'), { badSig: true }))).toMatchObject({ ok: false });
    expect(lock.unlock('localhost', dev.get(lock.challenge('unlock', 'localhost'), { origin: 'http://evil.test' }))).toMatchObject({ ok: false });
    expect(lock.unlock('localhost', dev.get(lock.challenge('unlock', 'localhost'), { counter: 1 }))).toMatchObject({ ok: false, error: "the passkey's counter went backward" });
    // A token lasts 5 min idle, a challenge 5 min.
    const token = r.ok ? r.token : '';
    expect(lock.tokenOk(token)).toBe(true);
    t += 5 * 60_000;
    expect(lock.tokenOk(token)).toBe(false);
    const old = lock.challenge('unlock', 'localhost');
    t += 5 * 60_000 + 1;
    expect(lock.unlock('localhost', dev.get(old))).toMatchObject({ ok: false, status: 401 });
    expect(lock.off()).toBe(1);
    expect(lock.isOn()).toBe(false);
  });

  it("imports the legacy lock file, accepts the same passkey and never lowers its counter", () => {
    // The imported file shares the same version, generation and credential fields.
    const store = tempDir('store');
    const today = createHiddenLock({ dir: store });
    const dev = device('localhost');
    expect(today.register('localhost', dev.create(today.challenge('setup', 'localhost')))).toMatchObject({ ok: true });
    expect(today.unlock('localhost', dev.get(today.challenge('unlock', 'localhost'))).ok).toBe(true);
    const dir = tempDir('data');
    expect(importLock(dir, tempDir('empty'))).toEqual({ found: false, credentials: 0, added: 0, already: 0 });
    expect(importLock(dir, store)).toEqual({ found: true, credentials: 1, added: 1, already: 0 });
    expect((fs.statSync(`${dir}/${LOCK_FILE}`).mode & 0o777).toString(8)).toBe('600');
    expect(JSON.parse(fs.readFileSync(`${dir}/${LOCK_FILE}`, 'utf8'))).toEqual(JSON.parse(fs.readFileSync(`${store}/${LOCK_FILE}`, 'utf8')));
    const lock = createHiddenLock({ dir });
    expect(lock.isOn()).toBe(true);
    expect(lock.unlock('localhost', dev.get(lock.challenge('unlock', 'localhost'))).ok).toBe(true);
    // On a second import keep the higher local counter (2) over the imported counter (1).
    expect(importLock(dir, store)).toEqual({ found: true, credentials: 1, added: 0, already: 1 });
    expect(lock.unlock('localhost', dev.get(lock.challenge('unlock', 'localhost'), { counter: 2 }))).toMatchObject({ ok: false, error: "the passkey's counter went backward" });
    // A file that cannot be used fails the import and writes nothing.
    const broken = tempDir('broken');
    fs.writeFileSync(`${broken}/${LOCK_FILE}`, '{"v":1,"credentials":[{"id":"x"}]}');
    const fresh = tempDir('fresh');
    expect(importLock(fresh, broken)).toMatchObject({ found: true, problem: `${LOCK_FILE} credential 1 has no id, host, algorithm or key` });
    fs.writeFileSync(`${broken}/${LOCK_FILE}`, 'not json');
    expect(importLock(fresh, broken)).toMatchObject({ problem: `${LOCK_FILE} is not JSON` });
    expect(fs.existsSync(`${fresh}/${LOCK_FILE}`)).toBe(false);
  });
});

describe('the routes and the gate', () => {
  function setup() {
    const t = testApp();
    const me = t.owner.userId;
    const ev = (type: string, payload: J, origin: J | null = null) => ({ type, ownerId: me, actor: 'system' as const, auth: 'system' as const, source: 'import:test' as const, origin, payload });
    commit(t.folder.db, [
      ev('post.put', { item: { type: 'post', host: 'laptop', workspace: 'p', id: 'dinner' }, title: 'Dinner', blocks: [{ type: 'text', text: 'Friday' }], status: 'review' }, { host: 'laptop', harness: 'openclaw', repo: 'personal' }),
      ev('hide.set', { scope: 'item', key: 'post:laptop/p/dinner', hidden: true }),
    ]);
    const browser = (extra: Record<string, string> = {}) => t.asUser({ host: 'localhost', 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0 (iPhone)', ...extra });
    return { ...t, browser };
  }

  it('turns on from the page, refuses hidden reads without a token, and lets a token through', async () => {
    const t = setup();
    const dev = device('localhost');
    const info = await body(await t.req('GET', '/api/hidden/lock', t.browser()));
    expect(info.lock).toMatchObject({ on: false, can: true, rpId: 'localhost', here: 0 });
    // Off: ?hidden=1 works for the person.
    expect((await t.req('GET', '/api/feed?hidden=1', t.browser())).status).toBe(200);
    const setupChallenge = String((info.lock as Json).setup);
    const made = await body(await t.req('POST', '/api/hidden/lock/setup', t.browser(), dev.create(setupChallenge)));
    expect(made).toMatchObject({ ok: true, label: 'Test phone · Safari', lock: { on: true, here: 1 } });
    // On: every hidden read, the list and showing again are refused without a live token.
    for (const p of ['/api/feed?hidden=1', '/api/posts/laptop/p/dinner?hidden=1', '/api/boards?hidden=1', '/api/hidden']) {
      const r = await t.req('GET', p, t.browser());
      expect(r.status, p).toBe(401);
      expect(await body(r)).toMatchObject({ locked: true });
    }
    expect((await t.req('POST', '/api/hidden', t.browser(), { scope: 'item', type: 'post', host: 'laptop', workspace: 'p', id: 'dinner', hidden: false })).status).toBe(401);
    // Requesting hidden boards for a run requires an unlock token. A normal run leaves those boards out.
    const run = await t.req('POST', '/api/taste-run?hidden=1', t.browser(), {});
    expect(run.status).toBe(401);
    expect(await body(run)).toMatchObject({ locked: true });
    // The hidden flag in the request body requires the same unlock token.
    const byBody = await t.req('POST', '/api/taste-run', t.browser(), { hidden: true });
    expect(byBody.status).toBe(401);
    expect(await body(byBody)).toMatchObject({ locked: true });
    expect((await t.req('POST', '/api/taste-run', t.browser(), {})).status).toBe(200);
    // Allow delayed vote and note saves after the page releases its token. Opening the next round returns the whole
    // board, so it still requires an unlock.
    commit(t.folder.db, [{ type: 'board.put', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'import:test', origin: null, payload: { boardId: 'gifts', title: 'Gifts', cards: 1, voters: [], solo: true, sitting: 1, entry: '', files: 0, bytes: 1, spec: { meta: { title: 'Gifts' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A' }] }] }] } } }, { type: 'hide.set', ownerId: t.owner.userId, actor: 'system', auth: 'system', source: 'import:test', origin: null, payload: { scope: 'board', key: 'gifts', hidden: true } }]);
    expect((await t.req('PUT', '/api/boards/gifts/notes/c1?hidden=1', t.browser(), { text: 'for Sam' })).status).toBe(200);
    expect((await t.req('PUT', '/api/boards/gifts/votes/c1?hidden=1', t.browser(), { v: 'agree' })).status).toBe(200);
    expect((await t.req('GET', '/api/boards/gifts?hidden=1', t.browser())).status).toBe(401);
    expect((await t.req('POST', '/api/boards/gifts/sitting?hidden=1', t.browser(), { sitting: 1 })).status).toBe(401);
    // Other API calls with ?hidden=1 require an unlock, including sessions, board votes, vote streams, scores and
    // marks. Media reads and voice replies after switching apps still run their own access checks.
    for (const [m, p] of [['GET', '/api/machines?hidden=1'], ['GET', '/api/inbox?hidden=1'], ['GET', '/api/taste-profile?hidden=1'], ['GET', '/api/boards/gifts/votes?hidden=1'], ['GET', '/api/boards/gifts/votes/stream?hidden=1'], ['GET', '/api/boards/gifts/score?hidden=1'], ['POST', '/api/posts/laptop/p/dinner/marks?hidden=1']] as const) {
      expect((await t.req(m, p, t.browser(), m === 'POST' ? {} : undefined)).status, p).toBe(401);
    }
    for (const p of ['/api/files/laptop/p/nope?hidden=1', '/api/boards/gifts/files/img/a.png?hidden=1', '/api/voice/nope?hidden=1']) {
      expect((await t.req('GET', p, t.browser())).status, p).not.toBe(401);
    }
    expect((await t.req('POST', '/api/posts/laptop/p/dinner/voice?hidden=1', t.browser(), {})).status).not.toBe(401);
    // Not behind it: the plain feed, hiding, and setup without a token is refused.
    expect((await t.req('GET', '/api/feed', t.browser())).status).toBe(200);
    expect((await t.req('POST', '/api/hidden', t.browser(), { scope: 'source', match: { repo: 'work' } })).status).toBe(200);
    const fresh = await body(await t.req('GET', '/api/hidden/lock', t.browser()));
    expect(fresh.lock).toMatchObject({ on: true, setup: '' });
    expect((await t.req('POST', '/api/hidden/lock/setup', t.browser(), device('localhost').create('x'))).status).toBe(401);
    // A signature unlocks; the token reads hidden things; release ends it.
    const unlocked = await body(await t.req('POST', '/api/hidden/lock/unlock', t.browser(), dev.get(String((fresh.lock as Json).challenge))));
    const pass = String(unlocked.pass);
    expect((await t.req('GET', '/api/feed?hidden=1', t.browser({ 'x-humanctl-unlock': pass }))).status).toBe(200);
    expect((await t.req('GET', '/api/hidden', t.browser({ 'x-humanctl-unlock': pass }))).status).toBe(200);
    expect((await t.req('GET', '/api/machines?hidden=1', t.browser({ 'x-humanctl-unlock': pass }))).status).toBe(200);
    expect((await t.req('POST', '/api/posts/laptop/p/dinner/voice?hidden=1', t.browser({ 'x-humanctl-unlock': pass }), {})).status).not.toBe(401);
    expect((await t.req('POST', '/api/hidden/lock/release', t.browser({ 'x-humanctl-unlock': pass }), {})).status).toBe(200);
    expect((await t.req('GET', '/api/feed?hidden=1', t.browser({ 'x-humanctl-unlock': pass }))).status).toBe(401);
    // Off needs a fresh signature.
    const again = await body(await t.req('GET', '/api/hidden/lock', t.browser()));
    expect((await t.req('POST', '/api/hidden/lock/off', t.browser(), dev.get(String((again.lock as Json).challenge), { badSig: true }))).status).toBe(401);
    const again2 = await body(await t.req('GET', '/api/hidden/lock', t.browser()));
    expect(await body(await t.req('POST', '/api/hidden/lock/off', t.browser(), dev.get(String((again2.lock as Json).challenge))))).toMatchObject({ ok: true, lock: { on: false } });
    expect((await t.req('GET', '/api/feed?hidden=1', t.browser())).status).toBe(200);
  });

  // A token can read its host's hidden board with or without ?hidden=1. The lock still applies to a person's
  // browser.
  it("lets a host's token read its own hidden board, score and files while the lock is on; frames an HTML card", async () => {
    const t = setup();
    const dev = device('localhost');
    const info = await body(await t.req('GET', '/api/hidden/lock', t.browser()));
    expect((await t.req('POST', '/api/hidden/lock/setup', t.browser(), dev.create(String((info.lock as Json).setup)))).status).toBe(200);
    const own = await t.issue('mac');
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const spec = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'A record player' }, { id: 'h1', n: 2, kind: 'html', title: 'Hero', html: '<div>Hi</div>' }] }] }] };
    expect((await t.req('POST', '/api/boards/gift/files', t.asToken(own), { path: 'img/a.png', content: PNG })).status).toBe(200);
    // The board put publishes the named upload.
    expect((await t.req('PUT', '/api/boards/gift', t.asToken(own), { spec, files: { 'img/a.png': crypto.createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex') } })).status).toBe(200);
    expect((await t.req('POST', '/api/hidden', t.browser(), { scope: 'board', boardId: 'gift' })).status).toBe(200);
    for (const p of ['/api/boards/gift', '/api/boards/gift/score', '/api/boards/gift/votes', '/api/boards/gift/files/img/a.png']) {
      expect((await t.req('GET', p, t.asToken(own))).status, `token ${p}`).toBe(200);
      expect((await t.req('GET', `${p}?hidden=1`, t.asToken(own))).status, `token ${p}?hidden=1`).toBe(200);
    }
    expect((await t.req('GET', '/api/boards/gift?hidden=1', t.browser())).status).toBe(401);
    expect((await t.req('GET', '/api/boards/gift', t.browser())).status).toBe(403);
    // An iframe src cannot supply the unlock header. As with pictures, the route still requires ?hidden=1 for a
    // person to read a hidden board's HTML card.
    expect((await t.req('GET', '/api/boards/gift/cards/h1/html?hidden=1', t.browser())).status).toBe(200);
    expect((await t.req('GET', '/api/boards/gift/files/img/a.png?hidden=1', t.browser())).status).toBe(200);
    expect((await t.req('GET', '/api/boards/gift/cards/h1/html', t.browser())).status).toBe(403);
    expect((await t.req('GET', '/api/boards/gift/cards/h1/html', t.asToken(own))).status).toBe(200);
  });

  it('an IP address can not ask for a passkey, and an agent token never meets the lock', async () => {
    const t = setup();
    const info = await body(await t.req('GET', '/api/hidden/lock', t.browser({ host: '127.0.0.1:8765' })));
    expect(info.lock).toMatchObject({ can: false, rpId: '', challenge: '', setup: '' });
    const token = await t.issue('laptop', ['post', 'feed.read']);
    expect((await t.req('GET', '/api/hidden/lock', t.asToken(token))).status).toBe(403);
  });
});
