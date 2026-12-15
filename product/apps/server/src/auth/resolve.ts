// resolveActor checks agent tokens before proxy sign-in. When an Authorization header is present, the token must
// match an active SHA-256 hash in agent_tokens. Invalid tokens never fall back to proxy sign-in.
// Trust the proxy's email header (settings.proxy_email_header) only after checking settings.proxy_secret_header
// against HUMANCTL_PROXY_SECRET. Unknown emails require settings.proxy_new_users to be "member".

import crypto from 'node:crypto';

import { TOKEN_RE } from '@humanctl/api';
import { ensureUser, findUserByEmail, getSetting, getUser, parseJson, Statements, voterFor } from '@humanctl/db';

import type { Actor, Deps } from '../context.ts';
import { hasSession } from './device.ts';
import { tokenSeen } from '../link-store.ts';

/** A refusal carries the email only when the proxy secret matched, so it is the email the proxy signed in. */
export type Resolved = { ok: true; actor: Actor } | { ok: false; status: 401 | 403; error: string; email?: string };

const sha = (s: string): Buffer => crypto.createHash('sha256').update(s).digest();
/** Compares two secrets in constant time (over their hashes, so lengths do not leak). */
export const sameSecret = (a: string, b: string): boolean => crypto.timingSafeEqual(sha(a), sha(b));

export function resolveActor(deps: Deps, header: (name: string) => string | undefined): Resolved {
  const db = deps.folder.db;
  const authz = header('authorization');
  if (authz !== undefined) {
    const m = /^Bearer\s+(\S+)$/i.exec(authz.trim());
    const token = m?.[1] ?? '';
    if (!TOKEN_RE.test(token)) return { ok: false, status: 401, error: 'the Authorization header is not an agent token (Bearer hct_ plus 48 hex)' };
    const row = new Statements(db).get('SELECT t.owner_id, t.token_id, t.host, t.scopes, t.revoked_at, u.disabled_at FROM agent_tokens t JOIN users u ON u.user_id = t.owner_id WHERE t.token_sha256 = ?', crypto.createHash('sha256').update(token).digest('hex'));
    if (!row) return { ok: false, status: 401, error: 'this agent token is not known to this server' };
    if (row.revoked_at) return { ok: false, status: 401, error: 'this agent token was revoked' };
    if (row.disabled_at) return { ok: false, status: 403, error: 'this account is disabled' };
    // Settings shows each token's last use (routes/session.ts tokenList); a read writes no event, so it is kept here.
    tokenSeen(deps).set(String(row.token_id), new Date().toISOString());
    return { ok: true, actor: { kind: 'token', tokenId: String(row.token_id), ownerId: String(row.owner_id), host: String(row.host), scopes: parseJson<string[]>(row.scopes, []), auth: 'token' } };
  }

  const secretHeader = getSetting(db, 'proxy_secret_header');
  const given = header(secretHeader);
  if (given === undefined) return { ok: false, status: 401, error: 'not signed in: send an agent token, or come through the sign-in proxy' };
  if (!deps.cfg.proxySecret) return { ok: false, status: 401, error: 'proxy sign-in is off on this server: HUMANCTL_PROXY_SECRET is not set' };
  if (!sameSecret(given, deps.cfg.proxySecret)) return { ok: false, status: 401, error: 'the proxy secret does not match' };
  const email = (header(getSetting(db, 'proxy_email_header')) ?? '').trim().toLowerCase();
  if (!email) return { ok: false, status: 401, error: 'the proxy sent no email' };
  let user = findUserByEmail(db, email);
  if (!user && getSetting(db, 'proxy_new_users') === 'member') {
    const name = header(getSetting(db, 'proxy_name_header'))?.trim().slice(0, 120) || null;
    user = ensureUser(db, { email, name, addedVia: 'proxy' });
  }
  if (!user) return { ok: false, status: 403, error: 'this email has no account on this server', email };
  if (user.disabledAt) return { ok: false, status: 403, error: 'this account is disabled', email };
  return { ok: true, actor: { kind: 'user', userId: user.userId, ownerId: user.userId, email: user.email, name: user.name, voterId: voterFor(db, user.userId), auth: 'proxy' } };
}

/** The socket's remote address (none under app.request in a test), without IPv4-mapped IPv6's prefix. */
function remoteAddress(env: unknown): string | null {
  const a = (env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
  return typeof a === 'string' && a ? a.replace(/^::ffff:/, '') : null;
}
const loopbackAddress = (a: string | null): boolean => a === '::1' || (!!a && /^127\.\d+\.\d+\.\d+$/.test(a));

/**
 * Local owner access requires a loopback connection without an Authorization header or proxy secret. A persistent
 * feed also requires a valid browser session. Only a throwaway server with its placeholder owner may skip sign-in.
 * Record local owner events with the same auth value as proxy sign-in.
 */
export function localOwner(deps: Deps, header: (name: string) => string | undefined, env: unknown): Resolved | null {
  const session = deps.cfg.localSession;
  if (!deps.cfg.localOwner && !session) return null;
  if (session && !hasSession(session, header)) return null;
  const db = deps.folder.db;
  if (header('authorization') !== undefined || header(getSetting(db, 'proxy_secret_header')) !== undefined) return null;
  if (!loopbackAddress(remoteAddress(env))) return null;
  const row = new Statements(db).get('SELECT user_id FROM users ORDER BY created_at LIMIT 1');
  const user = row ? getUser(db, String(row.user_id)) : null;
  if (!user || user.disabledAt) return null;
  return { ok: true, actor: { kind: 'user', userId: user.userId, ownerId: user.userId, email: user.email, name: user.name, voterId: voterFor(db, user.userId), auth: 'proxy' } };
}
