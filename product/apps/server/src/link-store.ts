// Pending `humanctl login` links last LINK_TTL_S and survive server restarts in <data folder>/link-requests.json
// (mode 0600). The file holds only the SHA-256 hash of the poll secret and never the token. Issue a token only when
// the approved machine polls so an uncollected link leaves no token behind.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { LINK_GRACE_S, LINK_TTL_S } from '@humanctl/api';

import type { Actor } from './context.ts';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/**
 * Limit new requests per minute and pending links per network address so one caller cannot take every slot.
 * LINK_ALL_MAX caps the total across addresses.
 */
export const LINK_STARTS_PER_MIN = 10;
export const LINK_PENDING_MAX = 20;
export const LINK_ALL_MAX = 500;

/** The file in the data folder that keeps the waiting links across a restart. */
export const LINKS_FILE = 'link-requests.json';

const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');

export interface Link {
  /** pollHash: the poll secret's sha256; the secret itself goes to the machine once, in the start's answer. */
  code: string; pollHash: string; host: string; label: string; harness: string | null;
  createdAt: number; expiresAt: number; status: 'pending' | 'allowed' | 'denied';
  /** The network address the start came from, shown on the page. */
  from: string | null;
  /** The person who allowed it: the token is issued as them when the machine collects it. */
  by?: Actor;
  /**
   * Set when the token was issued: its id and when. The link stays for LINK_GRACE_S after that, so a poll whose
   * answer was lost is answered with the same token (kept in memory only, see `issuedToken`), not a 404.
   */
  issued?: { tokenId: string; at: number };
}

export class LinkStore {
  private readonly byCode = new Map<string, Link>();
  private readonly byPoll = new Map<string, Link>();
  /** Each address's starts in the last minute (an unknown address counts as one). */
  private starts = new Map<string, number[]>();
  /** Issued tokens by poll hash, in memory for the grace window only: the file never holds a token. */
  private readonly tokens = new Map<string, string>();
  private readonly now: () => number;
  private readonly file: string | null;

  /** `file`: where the waiting links are kept across a restart; null keeps them in memory (tests). */
  constructor(now: () => number = Date.now, file: string | null = null) {
    this.now = now;
    this.file = file;
    for (const l of this.load()) { this.byCode.set(l.code, l); this.byPoll.set(l.pollHash, l); }
  }

  private load(): Link[] {
    if (!this.file) return [];
    let body: unknown;
    try { body = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return []; }
    const list = (body as { links?: unknown } | null)?.links;
    if (!Array.isArray(list)) return [];
    const t = this.now();
    return list.filter((l): l is Link => !!l && typeof l === 'object' && typeof (l as Link).code === 'string' && typeof (l as Link).pollHash === 'string'
      && typeof (l as Link).host === 'string' && typeof (l as Link).expiresAt === 'number' && (l as Link).expiresAt > t
      // An allowed link with nobody to issue as cannot be collected; it is not kept as pending.
      && !((l as Link).status === 'allowed' && !(l as Link).by));
  }

  /** Writes the waiting links (a temp file, then a rename), so a crash never leaves the file half written. */
  private save(): void {
    if (!this.file) return;
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify({ links: [...this.byCode.values()] }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  private sweep(): void {
    const t = this.now();
    let changed = false;
    for (const l of this.byCode.values()) {
      if (l.expiresAt <= t || (l.issued && l.issued.at + LINK_GRACE_S * 1000 <= t)) {
        this.byCode.delete(l.code); this.byPoll.delete(l.pollHash); this.tokens.delete(l.pollHash);
        changed = changed || !!l.issued;
      }
    }
    if (changed) this.save();
    for (const [k, list] of this.starts) {
      const kept = list.filter((s) => s > t - 60_000);
      if (kept.length) this.starts.set(k, kept); else this.starts.delete(k);
    }
  }

  private newCode(): string {
    for (;;) {
      const c = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
      const code = `${c.slice(0, 4)}-${c.slice(4)}`;
      if (!this.byCode.has(code)) return code;
    }
  }

  /** A new link and its poll secret (handed to the machine once), or null when too many were asked or wait. */
  start(req: { host: string; label?: string | undefined; harness?: string | undefined }, from: string | null = null): { link: Link; poll: string } | null {
    this.sweep();
    const key = from ?? '';
    const mine = this.starts.get(key) ?? [];
    const waiting = [...this.byCode.values()].filter((l) => (l.from ?? '') === key).length;
    if (mine.length >= LINK_STARTS_PER_MIN || waiting >= LINK_PENDING_MAX || this.byCode.size >= LINK_ALL_MAX) return null;
    const t = this.now();
    this.starts.set(key, [...mine, t]);
    const poll = crypto.randomBytes(32).toString('base64url');
    const link: Link = {
      code: this.newCode(), pollHash: sha(poll), host: req.host,
      label: req.label ?? `${req.harness ?? 'agents'} on ${req.host}`, harness: req.harness ?? null,
      createdAt: t, expiresAt: t + LINK_TTL_S * 1000, status: 'pending', from,
    };
    this.byCode.set(link.code, link);
    this.byPoll.set(link.pollHash, link);
    this.save();
    return { link, poll };
  }

  /** A waiting link by its code (any case), or undefined when there is none or it expired. */
  get(code: string): Link | undefined {
    this.sweep();
    return this.byCode.get(code.toUpperCase());
  }

  /** The link a poll secret names. */
  byPollSecret(poll: string): Link | undefined {
    this.sweep();
    return this.byPoll.get(sha(poll));
  }

  /** Record the owner's Allow or Deny decision once. */
  decide(link: Link, how: 'allowed' | 'denied', by: Actor): void {
    if (link.status !== 'pending') return;
    link.status = how;
    if (how === 'allowed') link.by = by;
    this.save();
  }

  /** The token's id is kept on the link; the token itself only in memory until the grace window ends. */
  markIssued(link: Link, tokenId: string, token: string): void {
    link.issued = { tokenId, at: this.now() };
    this.tokens.set(link.pollHash, token);
    this.save();
  }

  /** The token issued for this link, while it is still in memory (not after a restart). */
  issuedToken(link: Link): string | undefined {
    return this.tokens.get(link.pollHash);
  }

  /** Done with a link: its token was confirmed read, or it ended. The code and the poll secret are spent. */
  drop(link: Link): void {
    this.byCode.delete(link.code);
    this.byPoll.delete(link.pollHash);
    this.tokens.delete(link.pollHash);
    this.save();
  }
}

/** Each server's links, shared by its two listeners (they get the same deps). */
const stores = new WeakMap<object, LinkStore>();
export function linksOf(deps: { links?: LinkStore; folder: { dir: string } }): LinkStore {
  if (deps.links) return deps.links;
  let s = stores.get(deps);
  if (!s) { s = new LinkStore(Date.now, path.join(deps.folder.dir, LINKS_FILE)); stores.set(deps, s); }
  return s;
}

/** When each token last made a request since this server started (Settings' last use, with its last write). */
const seen = new WeakMap<object, Map<string, string>>();
export function tokenSeen(deps: object): Map<string, string> {
  let m = seen.get(deps);
  if (!m) { m = new Map(); seen.set(deps, m); }
  return m;
}
