// Protect hidden content in the browser with a passkey, for example using Face ID or Touch ID.
//
// The lock is on while <data folder>/hidden-lock.json holds at least one passkey: a WebAuthn credential made on the
// device by its platform authenticator with user verification; the server keeps its public key. To show hidden
// things the page asks the device to sign a challenge the server issued (one system prompt); the server checks it and
// answers with an unlock token, which the page holds in memory and sends as x-humanctl-unlock. While the lock is on,
// a browser's request for hidden things without a live token is refused (lock/gate.ts).
//
// A signature counts when: the challenge is one this server issued for this purpose, unused and under five minutes
// old; the origin's host is the host the request came to, over https (http only on localhost); the authenticator
// data names that host and carries both user-present and user-verified; the signature verifies with the stored key;
// and the counter did not go backward. No route turns the lock off, adds a passkey to a lock that is on, or unhides
// anything without a fresh signature. The way back without a passkey is `lock off` on the server's machine
// (src/main.ts). No timers: tokens and challenges are pruned when the next one is made.

import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

import { b64u, cborDecode, coseToJwk, parseAuthData, signatureOk, unb64u, type AuthData, type LockJwk } from './webauthn.ts';

export const UNLOCK_HEADER = 'x-humanctl-unlock';
export const LOCK_FILE = 'hidden-lock.json';
const CHALLENGE_MS = 5 * 60_000;
const TOKEN_IDLE_MS = 5 * 60_000; // a showing page reads at least once a minute
const TOKEN_MAX_MS = 8 * 3600_000;
const KEEP = 128;

export interface LockCredential {
  /** base64url of the credential id. */
  id: string;
  /** The host it was made for; a browser offers it only there. */
  rpId: string;
  /** COSE: -7 ES256, -257 RS256, -8 EdDSA. */
  alg: number;
  jwk: LockJwk;
  label: string;
  createdAt: string;
  lastUsedAt?: string;
  counter: number;
}
interface LockFileBody { v: 1; gen: string; credentials: LockCredential[] }

export type LockFail = { ok: false; status: 400 | 401; error: string };
const fail = (status: 400 | 401, error: string): LockFail => ({ ok: false, status, error });

/** The host a request came to, as a passkey's relying party: a name, never an address. */
export function lockRpId(host: string | undefined): string {
  const raw = String(host ?? '').trim().toLowerCase();
  const name = raw.startsWith('[') ? '' : raw.replace(/:\d+$/, '');
  return name && !net.isIP(name) && /^[a-z0-9.-]+$/.test(name) && /[a-z]/.test(name) ? name : '';
}

/**
 * A browser says so in headers a page's script cannot remove: Sec-Fetch-Site on every request to a secure address,
 * Origin on a write, and its User-Agent. A client that is not a browser is not what the lock stands in front of.
 */
export function fromBrowser(header: (name: string) => string | undefined): boolean {
  return header('sec-fetch-site') !== undefined || header('origin') !== undefined || /^Mozilla\//.test(header('user-agent') ?? '');
}

export interface LockStatus { on: boolean; total: number; here: number; ids: string[]; devices: string[] }

export interface HiddenLock {
  file: string;
  isOn: () => boolean;
  status: (rpId: string) => LockStatus;
  list: () => Array<Omit<LockCredential, 'jwk'>>;
  challenge: (kind: 'unlock' | 'setup', rpId: string) => string;
  /** Adds a passkey from a navigator.credentials.create() answer; returns an unlock token. */
  register: (rpId: string, body: Record<string, unknown>) => { ok: true; token: string; label: string } | LockFail;
  /** Checks a navigator.credentials.get() answer; returns an unlock token. */
  unlock: (rpId: string, body: Record<string, unknown>) => { ok: true; token: string } | LockFail;
  tokenOk: (token: unknown) => boolean;
  release: (token: unknown) => void;
  /** Every passkey goes; the lock is off. */
  off: () => number;
  /** One passkey, by list number, id prefix or label. */
  remove: (which: string) => number;
}

export function createHiddenLock(opts: { dir: string; now?: () => number }): HiddenLock {
  const file = path.join(opts.dir, LOCK_FILE);
  const now = opts.now ?? Date.now;
  const empty = (): LockFileBody => ({ v: 1, gen: '', credentials: [] });
  let cache: LockFileBody = empty();
  let cacheMtime = -1;
  // Read again when the file's time changes, so `lock off` on the machine reaches a running server.
  function load(): LockFileBody {
    let mtime: number;
    try { mtime = fs.statSync(file).mtimeMs; } catch { cache = empty(); cacheMtime = -1; return cache; }
    if (mtime === cacheMtime) return cache;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LockFileBody>;
      const list = Array.isArray(raw.credentials) ? raw.credentials.filter((c) => c && typeof c.id === 'string' && typeof c.rpId === 'string' && c.jwk && typeof c.alg === 'number') : [];
      cache = { v: 1, gen: typeof raw.gen === 'string' ? raw.gen : '', credentials: list };
    } catch {
      // A file that is there and cannot be read keeps the lock on with no way in from a page.
      cache = { v: 1, gen: 'unreadable', credentials: [{ id: 'unreadable', rpId: '', alg: 0, jwk: {}, label: 'unreadable lock file', createdAt: '', counter: 0 }] };
    }
    cacheMtime = mtime;
    return cache;
  }
  function save(next: LockFileBody): void {
    fs.mkdirSync(opts.dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
    cacheMtime = -1;
  }
  const isOn = (): boolean => load().credentials.length > 0;

  const challenges = new Map<string, { kind: 'unlock' | 'setup'; rpId: string; exp: number }>();
  const tokens = new Map<string, { made: number; seen: number; gen: string }>();
  function trim<T>(m: Map<string, T>, live: (v: T) => boolean): void {
    for (const [k, v] of m) if (!live(v)) m.delete(k);
    while (m.size >= KEEP) { const first = m.keys().next().value; if (first === undefined) break; m.delete(first); }
  }
  function challenge(kind: 'unlock' | 'setup', rpId: string): string {
    trim(challenges, (c) => c.exp > now());
    const c = b64u(crypto.randomBytes(32));
    challenges.set(c, { kind, rpId, exp: now() + CHALLENGE_MS });
    return c;
  }
  function issue(): string {
    trim(tokens, (t) => now() - t.seen < TOKEN_IDLE_MS && now() - t.made < TOKEN_MAX_MS);
    const t = b64u(crypto.randomBytes(32));
    tokens.set(t, { made: now(), seen: now(), gen: load().gen });
    return t;
  }
  function tokenOk(token: unknown): boolean {
    const t = typeof token === 'string' ? tokens.get(token) : undefined;
    if (!t) return false;
    if (now() - t.seen >= TOKEN_IDLE_MS || now() - t.made >= TOKEN_MAX_MS || t.gen !== load().gen) { tokens.delete(token as string); return false; }
    t.seen = now();
    return true;
  }

  // What both ceremonies share: the client data names the right type, a challenge of this kind that is still good
  // (used up here), and this host as the origin.
  function clientData(rpId: string, body: Record<string, unknown>, type: 'webauthn.create' | 'webauthn.get', kind: 'unlock' | 'setup'): { raw: Buffer } | LockFail {
    if (!rpId) return fail(400, 'a passkey needs a host name; an address has none');
    const raw = unb64u(body.clientDataJSON);
    if (!raw) return fail(400, 'clientDataJSON is missing');
    let cd: Record<string, unknown>;
    try { cd = JSON.parse(raw.toString('utf8')) as Record<string, unknown>; } catch { return fail(400, 'clientDataJSON is not JSON'); }
    if (cd.type !== type) return fail(400, `expected ${type}`);
    const ch = typeof cd.challenge === 'string' ? challenges.get(cd.challenge) : undefined;
    if (typeof cd.challenge === 'string') challenges.delete(cd.challenge);
    if (!ch || ch.kind !== kind || ch.rpId !== rpId || ch.exp <= now()) return fail(401, 'that challenge is unknown, used or too old');
    let origin: URL;
    try { origin = new URL(String(cd.origin)); } catch { return fail(401, 'bad origin'); }
    if (origin.hostname !== rpId || !(origin.protocol === 'https:' || (origin.protocol === 'http:' && rpId === 'localhost'))) return fail(401, 'the signature was made for another address');
    if (cd.crossOrigin === true) return fail(401, 'the signature was made inside another site');
    return { raw };
  }
  function authData(rpId: string, buf: Buffer | null): AuthData | LockFail {
    const ad = buf ? parseAuthData(buf) : null;
    if (!ad) return fail(400, 'authenticator data is missing or malformed');
    if (!ad.rpIdHash.equals(crypto.createHash('sha256').update(rpId).digest())) return fail(401, 'the passkey belongs to another address');
    if (!(ad.flags & 0x01) || !(ad.flags & 0x04)) return fail(401, 'the device did not verify the person (Touch ID, Face ID or its passcode)');
    return ad;
  }

  function register(rpId: string, body: Record<string, unknown>): { ok: true; token: string; label: string } | LockFail {
    const cd = clientData(rpId, body, 'webauthn.create', 'setup');
    if ('ok' in cd) return cd;
    const att = unb64u(body.attestationObject);
    let raw: Buffer | null;
    try { const m = att ? cborDecode(att).value : null; const v = m instanceof Map ? m.get('authData') : null; raw = Buffer.isBuffer(v) ? v : null; } catch { raw = null; }
    const ad = authData(rpId, raw);
    if ('ok' in ad) return ad;
    const key = ad.cose ? coseToJwk(ad.cose) : null;
    if (!ad.credentialId || !key) return fail(400, 'the passkey uses a key type this server does not read (ES256, RS256 or EdDSA)');
    const id = b64u(ad.credentialId);
    const label = (typeof body.label === 'string' ? body.label : '').replace(/[^\x20-\x7E·]/g, '').trim().slice(0, 40) || 'A device';
    const cur = load();
    const cred: LockCredential = { id, rpId, alg: key.alg, jwk: key.jwk, label, createdAt: new Date(now()).toISOString(), counter: ad.counter };
    save({ v: 1, gen: cur.gen && cur.gen !== 'unreadable' ? cur.gen : b64u(crypto.randomBytes(9)), credentials: [...cur.credentials.filter((c) => c.id !== id && c.id !== 'unreadable'), cred] });
    return { ok: true, token: issue(), label };
  }

  function unlock(rpId: string, body: Record<string, unknown>): { ok: true; token: string } | LockFail {
    const cd = clientData(rpId, body, 'webauthn.get', 'unlock');
    if ('ok' in cd) return cd;
    const cur = load();
    const cred = cur.credentials.find((c) => c.id === body.id && c.rpId === rpId);
    if (!cred) return fail(401, 'that passkey is not one this server knows');
    const raw = unb64u(body.authenticatorData);
    const sig = unb64u(body.signature);
    const ad = authData(rpId, raw);
    if ('ok' in ad) return ad;
    if (!raw || !sig || !signatureOk(cred, Buffer.concat([raw, crypto.createHash('sha256').update(cd.raw).digest()]), sig)) return fail(401, 'the signature does not verify');
    // A counter that goes backward means a copied authenticator. A synced passkey always says 0.
    if ((ad.counter || cred.counter) && ad.counter <= cred.counter) return fail(401, "the passkey's counter went backward");
    save({ ...cur, credentials: cur.credentials.map((c) => (c === cred ? { ...c, counter: ad.counter, lastUsedAt: new Date(now()).toISOString() } : c)) });
    return { ok: true, token: issue() };
  }

  return {
    file, isOn, challenge, register, unlock, tokenOk,
    status: (rpId) => {
      const all = load().credentials;
      const here = all.filter((c) => c.rpId === rpId);
      return { on: all.length > 0, total: all.length, here: here.length, ids: here.map((c) => c.id), devices: all.map((c) => c.label) };
    },
    list: () => load().credentials.map((c) => ({ id: c.id, rpId: c.rpId, alg: c.alg, label: c.label, createdAt: c.createdAt, counter: c.counter, ...(c.lastUsedAt ? { lastUsedAt: c.lastUsedAt } : {}) })),
    release: (token) => { if (typeof token === 'string') tokens.delete(token); },
    off: () => { const n = load().credentials.length; save(empty()); tokens.clear(); return n; },
    remove: (which) => {
      const cur = load();
      const keep = cur.credentials.filter((c, i) => !(String(i + 1) === which || (which.length >= 4 && c.id.startsWith(which)) || c.label.toLowerCase() === which.toLowerCase()));
      const n = cur.credentials.length - keep.length;
      if (n) { save(keep.length ? { ...cur, credentials: keep } : empty()); if (!keep.length) tokens.clear(); }
      return n;
    },
  };
}

/** One lock per data folder in this process: challenges and tokens live in memory, so the routes and the gate share it. */
const locks = new Map<string, HiddenLock>();
export const lockOf = (dir: string): HiddenLock => {
  let l = locks.get(dir);
  if (!l) { l = createHiddenLock({ dir }); locks.set(dir, l); }
  return l;
};

export interface LockImport { found: boolean; credentials: number; added: number; already: number; problem?: string }

/**
 * Import passkeys from the legacy hidden-lock.json so they continue to work at the same host. Keep all fields,
 * including signature counters. Preserve existing credentials and the lock generation. If the same credential
 * appears twice, keep the higher counter to prevent replay. An unreadable file or a credential missing its id, host,
 * algorithm or key fails the import without changing the lock.
 */
export function importLock(dir: string, store: string): LockImport {
  const from = path.join(store, LOCK_FILE);
  let text: string;
  try { text = fs.readFileSync(from, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { found: false, credentials: 0, added: 0, already: 0 };
    return { found: true, credentials: 0, added: 0, already: 0, problem: `${LOCK_FILE} cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'})` };
  }
  let body: Partial<LockFileBody>;
  try { body = JSON.parse(text) as Partial<LockFileBody>; } catch { return { found: true, credentials: 0, added: 0, already: 0, problem: `${LOCK_FILE} is not JSON` }; }
  const list = Array.isArray(body.credentials) ? body.credentials : null;
  const bad = list ? list.findIndex((c) => !c || typeof c.id !== 'string' || !c.id || typeof c.rpId !== 'string' || typeof c.alg !== 'number' || !c.jwk || typeof c.jwk !== 'object') : -1;
  if (!list || bad >= 0) return { found: true, credentials: list?.length ?? 0, added: 0, already: 0, problem: list ? `${LOCK_FILE} credential ${bad + 1} has no id, host, algorithm or key` : `${LOCK_FILE} has no credentials list` };
  const to = path.join(dir, LOCK_FILE);
  let cur: LockFileBody = { v: 1, gen: '', credentials: [] };
  try { cur = JSON.parse(fs.readFileSync(to, 'utf8')) as LockFileBody; } catch { /* none yet */ }
  const have = new Map((Array.isArray(cur.credentials) ? cur.credentials : []).map((c) => [c.id, c]));
  let added = 0;
  let already = 0;
  for (const c of list) {
    const was = have.get(c.id);
    if (was) { already += 1; have.set(c.id, { ...was, counter: Math.max(was.counter ?? 0, typeof c.counter === 'number' ? c.counter : 0) }); }
    else { added += 1; have.set(c.id, { ...c, counter: typeof c.counter === 'number' ? c.counter : 0 }); }
  }
  const next: LockFileBody = { v: 1, gen: cur.gen || (typeof body.gen === 'string' && body.gen) || crypto.randomBytes(8).toString('hex'), credentials: [...have.values()] };
  if (next.credentials.length) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${to}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, to);
  }
  return { found: true, credentials: list.length, added, already };
}
