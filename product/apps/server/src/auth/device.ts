// A local browser session lasts one server run. A paired phone can reconnect
// to its HTTPS origin for 30 days. Store only the hash of that credential.
import crypto from 'node:crypto';
import fs from 'node:fs';

import type { LocalSession } from '../local.ts';

export const PHONE_COOKIE = '__Host-humanctl';
export const PAIR_SECONDS = 30 * 24 * 60 * 60;

export function parseSite(raw: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('--site needs the HTTPS address of your reverse proxy, for example https://feed.example.org'); }
  if (url.protocol !== 'https:' || !/^[a-z0-9.-]+$/.test(url.hostname) || url.origin !== raw.replace(/\/$/, '').toLowerCase()) {
    throw new Error('--site needs a dedicated HTTPS origin with no credentials, path, query or fragment');
  }
  return url.origin;
}

export const digest = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
export const isPhone = (session: LocalSession, host: string | undefined): boolean => !!session.site && new URL(session.site).host === host;
export const localCookie = (port: number): string => `humanctl_${port}`;

export function hasSession(session: LocalSession, header: (name: string) => string | undefined): boolean {
  const phone = isPhone(session, header('host'));
  const key = (phone ? PHONE_COOKIE : localCookie(session.port)) + '=';
  const cookie = header('cookie')?.split(';').map((v) => v.trim()).find((v) => v.startsWith(key))?.slice(key.length);
  if (!cookie || !/^[0-9a-f]{64}$/.test(cookie)) return false;
  if (!phone) return crypto.timingSafeEqual(Buffer.from(cookie), Buffer.from(session.secret));
  try {
    const pair = JSON.parse(fs.readFileSync(session.pair, 'utf8')) as { site: string; hash: string; expires: number; profile: string };
    return pair.site === session.site && pair.profile === session.profile && Date.now() < pair.expires
      && crypto.timingSafeEqual(Buffer.from(digest(cookie)), Buffer.from(pair.hash));
  } catch { return false; }
}
