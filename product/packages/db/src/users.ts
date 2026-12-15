// People who sign in (users) and the install's settings. Both are written
// directly, never rebuilt from events (schema.sql). The owner's voter slug is
// linked to the owner's user id by a voter.link event, so every vote and answer
// names its voter.

import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { commit } from './events.ts';
import { voterSlug } from './import/normalize.ts';
import { Statements } from './sql.ts';

export interface User { userId: string; email: string; name: string | null; addedVia: string; createdAt: string; disabledAt: string | null }

const toUser = (r: Record<string, unknown>): User => ({
  userId: String(r.user_id), email: String(r.email), name: typeof r.name === 'string' ? r.name : null,
  addedVia: String(r.added_via), createdAt: String(r.created_at), disabledAt: typeof r.disabled_at === 'string' ? r.disabled_at : null,
});

/** The user id an email gets on first sight: stable, so an install and an import of the same owner agree. */
export const userIdFor = (email: string): string => `u_${crypto.createHash('sha256').update(`user\n${email.trim().toLowerCase()}`).digest('hex').slice(0, 20)}`;

export function findUserByEmail(db: DatabaseSync, email: string): User | null {
  const r = new Statements(db).get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', email.trim());
  return r ? toUser(r) : null;
}

export function getUser(db: DatabaseSync, userId: string): User | null {
  const r = new Statements(db).get('SELECT * FROM users WHERE user_id = ?', userId);
  return r ? toUser(r) : null;
}

export function ensureUser(db: DatabaseSync, u: { email: string; name?: string | null; addedVia: 'install' | 'proxy' | 'better-auth' | 'import'; createdAt?: string }): User {
  const email = u.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('an owner needs an email address');
  const found = findUserByEmail(db, email);
  if (found) return found;
  new Statements(db).run(`INSERT INTO users (user_id, email, name, auth_user_id, added_via, created_at) VALUES (?, ?, ?, NULL, ?, ?)`,
    userIdFor(email), email, u.name ?? null, u.addedVia, u.createdAt ?? new Date().toISOString());
  return findUserByEmail(db, email)!;
}

/** The voter slug linked to a user, from the voters projection. */
export function voterFor(db: DatabaseSync, userId: string): string | null {
  const r = new Statements(db).get('SELECT voter_id FROM voters WHERE user_id = ? ORDER BY created_at LIMIT 1', userId);
  return r ? String(r.voter_id) : null;
}

// ---- settings ----------------------------------------------------------------

export const DEFAULT_SETTINGS = {
  sign_in_mode: 'proxy',
  proxy_email_header: 'x-humanctl-email',
  proxy_name_header: 'x-humanctl-name',
  proxy_secret_header: 'x-humanctl-proxy-secret',
  proxy_new_users: 'refuse',
} as const;
export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export function getSetting(db: DatabaseSync, key: SettingKey): string {
  const r = new Statements(db).get('SELECT value FROM settings WHERE key = ?', key);
  return typeof r?.value === 'string' ? r.value : DEFAULT_SETTINGS[key];
}

export function setSetting(db: DatabaseSync, key: SettingKey, value: string): void {
  new Statements(db).run(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key, value, new Date().toISOString());
}

/**
 * The install: the owner's users row, the default settings, and the voter.link
 * that ties the owner's voter slug to the owner. Safe to run again.
 */
export function install(db: DatabaseSync, owner: { email: string; name: string; voterId?: string | undefined }): User & { voterId: string } {
  const user = ensureUser(db, { email: owner.email, name: owner.name, addedVia: 'install' });
  for (const k of Object.keys(DEFAULT_SETTINGS) as SettingKey[]) {
    new Statements(db).run('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', k, DEFAULT_SETTINGS[k], new Date().toISOString());
  }
  if (owner.voterId !== undefined && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(owner.voterId)) throw new Error(`${owner.voterId} is not a voter slug (lowercase letters, digits, dashes)`);
  const voterId = voterFor(db, user.userId) ?? owner.voterId ?? (voterSlug(owner.name) || 'owner');
  commit(db, [{
    type: 'voter.link', ownerId: user.userId, actor: 'system', auth: 'system', source: 'install',
    idempotencyKey: `owner-voter:${voterId}`, payload: { voterId, userId: user.userId, name: owner.name },
  }]);
  return { ...user, voterId: voterFor(db, user.userId) ?? voterId };
}
