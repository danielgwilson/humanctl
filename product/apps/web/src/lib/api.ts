import { profileHeaders } from '@humanctl/board/storage';
// Web requests use the signed-in browser session. These types describe the parts of packages/api's
// post views and packages/board's board views that the browser reads. Importing the API source here
// would pull in zod and the CLI's Node-only stream reader.

import { apiFailed } from './life';

export interface AnswerView { answerId: string; voterId: string; choiceId: string | null; note: string | null; via: 'page' | 'agent'; at: string; outcome: string }
export interface ReactionView { emoji: string; count: number; mine: boolean }
export type MarkName = 'saved' | 'pinned' | 'snoozed';
export interface Marks { savedAt: string | null; pinnedAt: string | null; snoozedUntil: string | null }
export interface ReplyView { replyId: string; from: 'human' | 'agent'; name: string | null; text: string; at: string; voice?: { id: string; seconds: number; peaks: string } | null }
/** A block from a post or an imported store. */
export type StoredBlock = { type: string } & Record<string, unknown>;

export interface PostView {
  key: string;
  kind: 'post' | 'note' | 'ask';
  host: string;
  workspace: string;
  id: string;
  title: string | null;
  summary: string | null;
  body: string | null;
  agent: string | null;
  blocks: StoredBlock[];
  status: string | null;
  needsYou: boolean;
  seenAt: string | null;
  createdAt: string;
  updatedAt: string;
  questionVersion?: string;
  answer: AnswerView | null;
  /** A later post from the same session settled this one. */
  supersededAt?: string | null;
  /** An imported ask its agent closed. */
  closed: { status: string; proceededWith: string | null; note: string | null; at: string } | null;
  origin: { harness: string | null; project: string | null; session: string | null; repo?: string | null; cwd?: string | null };
  replies: ReplyView[];
  pinnedAt: string | null;
  savedAt: string | null;
  snoozedUntil?: string | null;
  reactions?: ReactionView[];
  /** An imported ask's Details rows. */
  details?: { unblocks: string | null; whyNow: string | null; ifIgnored: string | null; reason: string | null } | null;
  /** The sending machine's alias and color, when it has one. */
  machine: { name: string | null; color: string | null } | null;
  /** What each artifact an imported media block names is. */
  media: Array<{ id: string; type: string | null; title: string | null; w: number | null; h: number | null }>;
  /** A hidden item, which the page holds only while hidden things show (lib/hidden.ts). */
  hidden?: boolean;
  /** Feed state for the current user. Older servers omit these fields. */
  archivedAt?: string | null;
  notInterestedAt?: string | null;
  readAt?: string | null;
  /** The dot marks unread posts and posts that still need attention. */
  unread?: boolean;
}

/** Feed state returned by a write to one item. */
export interface ItemState { archivedAt: string | null; notInterestedAt: string | null; readAt: string | null; unread: boolean }

import type { TasteProfile } from '@humanctl/board/score';
import type { BoardCover, BoardSummary, BoardView, PinView, WriteOpts } from '@humanctl/board/views';

import { hiddenOn, type HiddenList, type HiddenSummary } from './hidden';
import { lockedOut, unlockToken } from './unlock';

export type { BoardCardView, BoardCover, BoardPreview, BoardSummary, BoardView } from '@humanctl/board/views';
export type { TasteProfile } from '@humanctl/board/score';
export interface Me { kind: 'user' | 'token'; userId?: string; email?: string; name?: string | null; voterId?: string | null }
/** A machine and its newest session digest (packages/api src/machines.ts). */
export interface DigestSession { harness: string; id: string; repo: string; title: string; state: string; stateReason: string; tier: string; lastActiveMs: number; contextPct: number | null; costUSD: number | null; model?: string; hidden?: boolean }
export interface MachineView { host: string; name: string | null; color: string | null; digest: { ts: string; needsYou: number; working: number; titles: boolean; sessions: DigestSession[] } | null }
/** A machine asking to be let in (packages/api link.ts LinkView). */
export interface LinkView { code: string; host: string; label: string; harness: string | null; scopes: string[]; status: 'pending' | 'allowed' | 'denied'; createdAt: string; expiresAt: string; from: string | null; existing: Array<{ label: string | null; lastUsedAt: string | null }> }
/** An agent token (packages/api tokens.ts TokenView). */
export interface TokenView { tokenId: string; prefix: string; host: string; label: string | null; scopes: string[]; createdAt: string; revokedAt: string | null; lastUsedAt: string | null }

export type Result<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string; signedOut: boolean; data?: unknown };

// An open post or Archived may be the first to learn the browser changed accounts.
const signOutListeners = new Set<() => void>();
export function onPostSignOut(listener: () => void): () => void {
  signOutListeners.add(listener);
  return () => { signOutListeners.delete(listener); };
}
// Access has its own order. An optimistic write can invalidate older data, but cannot
// prove the reader is still signed in. A later full refresh can retire earlier refusals.
let requested = 0;
let confirmed = 0;
export function checkAccount(): { confirm: () => void; refuse: () => void } {
  const request = ++requested;
  return {
    confirm: () => { confirmed = Math.max(confirmed, request); },
    refuse: () => {
      if (request <= confirmed) return;
      for (const listener of signOutListeners) listener();
    },
  };
}
// Voice uses a binary body. Share the same account and Hidden checks with its uploader.
// Other endpoints like a passkey ceremony can return 401 for an expired challenge.
export function refusedAccess(path: string, status: number, json: unknown, refuse: () => void): boolean {
  if (status === 401 && json && typeof json === 'object' && 'locked' in json && json.locked === true) {
    lockedOut();
    return false;
  }
  const error = json && typeof json === 'object' && 'error' in json && typeof json.error === 'string' ? json.error : '';
  const signedOut = status === 401 || (status === 403 && /\baccount\b/.test(error));
  if (signedOut && (path.startsWith('/api/posts/') || path === '/api/me')) refuse();
  return signedOut;
}

/**
 * Keep opts.hidden on writes started while a hidden item was visible. Sending ?hidden=1 even after
 * Hidden turns off lets the server accept text entered before the switch.
 */
export async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, opts: WriteOpts & { questionVersion?: string } = {}): Promise<Result<T>> {
  const account = checkAccount();
  // Include hidden items in requests while Hidden is on. The Taste profile can name hidden boards,
  // and Settings can list hidden machines.
  if ((opts.hidden === true || hiddenOn()) && /^\/api\/(feed|posts|boards|taste-profile|tokens)(\/|\?|$)/.test(path)) path = `${path}${path.includes('?') ? '&' : '?'}hidden=1`;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
      // The server requires this header on user writes, so cross-origin attempts trigger a preflight.
      headers: { ...profileHeaders(), 'x-humanctl-client': 'page', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(unlockToken() ? { 'x-humanctl-unlock': unlockToken() } : {}), ...(opts.key ? { 'idempotency-key': opts.key } : {}), ...(opts.questionVersion ? { 'x-humanctl-question': opts.questionVersion } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : 'the server did not answer', signedOut: false };
  }
  // A sign-in proxy answers a signed-out fetch with a redirect to its login page, which a manual redirect reads as opaque.
  if (res.type === 'opaqueredirect') {
    refusedAccess(path, 401, null, account.refuse);
    return { ok: false, status: 0, error: 'sign-in needed', signedOut: true };
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  // All JSON endpoints here return an object. Headers alone cannot confirm a write.
  // Treat a missing or truncated body like a dropped connection, including for answer retries.
  if (res.ok) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      return { ok: false, status: 0, error: 'Incomplete server response. Refresh to check.', signedOut: false };
    }
    return { ok: true, status: res.status, data: json as T };
  }
  const error = json && typeof json === 'object' && 'error' in json && typeof json.error === 'string' ? json.error : `the server answered ${res.status}`;
  const signedOut = refusedAccess(path, res.status, json, account.refuse);
  if (!signedOut && res.status !== 401) apiFailed(method, path, res.status);
  return { ok: false, status: res.status, error, signedOut, data: json };
}

const seg = (s: string): string => encodeURIComponent(s);
export const postPath = (p: { host: string; workspace: string; id: string }): string => `/api/posts/${seg(p.host)}/${seg(p.workspace)}/${seg(p.id)}`;
/** A post route for this item; a note or an imported ask says its kind. */
const itemUrl = (p: { host: string; workspace: string; id: string; kind?: PostView['kind'] }, suffix = ''): string =>
  `${postPath(p)}${suffix}${p.kind && p.kind !== 'post' ? `?kind=${p.kind}` : ''}`;

/** A write on this item keeps the hidden flag it carries: the page holds a hidden item only while hidden things show. */
const itemWrite = (p: { hidden?: boolean }): WriteOpts => ({ hidden: p.hidden === true });

/** A card or note returned by GET /api/boards-search. Keep this type local to avoid importing the CLI stream reader. */
export interface BoardHit { boardId: string; boardTitle: string; kind: 'card' | 'note'; cardId: string; cardTitle: string | null; text: string; hidden?: boolean }

export const api = {
  me: () => call<Me>('GET', '/api/me'),
  feed: () => call<{ items: PostView[]; next: string | null; needsYou: number; hidden?: HiddenSummary }>('GET', '/api/feed?limit=200'),
  post: (p: PostView) => call<PostView>('GET', itemUrl(p)),
  /** One item by its address and kind; a hidden one answers 403 with hidden: true. */
  item: (p: { host: string; workspace: string; id: string; kind: PostView['kind'] }) => call<PostView>('GET', itemUrl(p)),
  answer: (p: PostView, body: { choiceId?: string; note?: string }, key?: string) => call<{ ok: true; answer: AnswerView }>('POST', itemUrl(p, '/answer'), body, { ...itemWrite(p), questionVersion: p.questionVersion, ...(key ? { key } : {}) }),
  seen: (p: PostView, on: boolean) => call<PostView>('POST', itemUrl(p, '/seen'), { on }, itemWrite(p)),
  reply: (p: PostView, text: string) => call<{ ok: true; reply: ReplyView }>('POST', itemUrl(p, '/replies'), { text }, itemWrite(p)),
  react: (p: PostView, emoji: string, on: boolean) => call<{ ok: true; reactions: ReactionView[] }>('POST', itemUrl(p, '/reactions'), { emoji, on }, itemWrite(p)),
  mark: (p: PostView, mark: MarkName, on: boolean, until?: string) => call<{ ok: true; marks: Marks }>('POST', itemUrl(p, '/marks'), { mark, on, ...(until ? { until } : {}) }, itemWrite(p)),
  // Archive, Not interested and Read are per user. Not interested also archives the post. Undo restores
  // the previous archive state. Read distinguishes opening a post from explicitly marking it read.
  archive: (p: PostView, on: boolean) => call<{ ok: true; state: ItemState }>('POST', itemUrl(p, '/archive'), { on }, itemWrite(p)),
  notInterested: (p: PostView, on: boolean) => call<{ ok: true; state: ItemState }>('POST', itemUrl(p, '/not-interested'), { on }, itemWrite(p)),
  read: (p: PostView, read: boolean, via: 'open' | 'toggle') => call<{ ok: true; state: ItemState }>('POST', itemUrl(p, '/read'), { read, via }, itemWrite(p)),
  /** Archived items for the current user, newest first. */
  archived: () => call<{ items: PostView[]; next: string | null; needsYou: number; hidden?: HiddenSummary }>('GET', '/api/feed?limit=200&archived=1'),
  boards: () => call<{ boards: BoardSummary[] }>('GET', '/api/boards'),
  /** Matching cards and notes, each with its board. */
  searchBoards: (q: string, hidden: boolean) => call<{ hits: BoardHit[] }>('GET', `/api/boards-search?q=${encodeURIComponent(q)}${hidden ? '&hidden=1' : ''}`),
  board: (id: string) => call<BoardView>('GET', `/api/boards/${seg(id)}`),
  // The board writes take the board's WriteOpts: the board's hidden flag when the write was made, and keepalive.
  vote: (board: string, card: string, v: string, opts?: WriteOpts) => call<{ v: string }>('PUT', `/api/boards/${seg(board)}/votes/${seg(card)}`, { v, ...(opts?.each ? { each: true } : {}), ...(opts?.undo ? { undo: true } : {}) }, opts),
  pins: (board: string, card: string, body: { pins: PinView[]; op: 'add' | 'edit' | 'move' | 'remove'; pin: number; previous?: PinView; w?: number; h?: number }, opts?: WriteOpts) => call<{ pins: PinView[] }>('PUT', `/api/boards/${seg(board)}/pins/${seg(card)}`, body, opts),
  sitting: (board: string, sitting: number, opts?: WriteOpts) => call<BoardView>('POST', `/api/boards/${seg(board)}/sitting`, { sitting }, opts),
  /** Set the cover of a Taste grid tile. Pass false to remove the cover. */
  cover: (board: string, card: string, on: boolean) => call<{ ok: true; cover: BoardCover | null }>('POST', `/api/boards/${seg(board)}/cards/${seg(card)}/cover`, { on }),
  /** Update archive status, tags or project. Omitted fields stay unchanged. Pass hidden for a visible hidden board. */
  boardMeta: (board: string, req: { archived?: boolean; tags?: string[]; project?: string | null }, hidden = false) =>
    call<{ ok: true; archived: boolean; tags: string[]; project: string | null; projectSet: string | null }>('POST', `/api/boards/${seg(board)}/meta`, req, hidden ? { hidden: true } : {}),
  opened: (board: string) => call<{ ok: true; openedAt: string | null }>('POST', `/api/boards/${seg(board)}/opened`, {}),
  tasteProfile: () => call<{ profile: TasteProfile }>('GET', '/api/taste-profile'),
  machines: () => call<{ machines: MachineView[] }>('GET', '/api/machines'),
  // humanctl login's page (screens/link.tsx) and Settings' Machines (screens/settings.tsx).
  link: (code: string) => call<LinkView>('GET', `/api/link/${seg(code)}`),
  linkDecide: (code: string, how: 'allow' | 'deny') => call<LinkView>('POST', `/api/link/${seg(code)}/${how}`, {}),
  tokens: () => call<{ tokens: TokenView[] }>('GET', '/api/tokens'),
  tokenRevoke: (tokenId: string) => call<TokenView>('DELETE', `/api/tokens/${seg(tokenId)}`),
  hiddenList: () => call<{ ok: true; hidden: HiddenSummary; list: HiddenList }>('GET', '/api/hidden'),
  hide: (body: HideBody) => call<{ ok: true; hidden: HiddenSummary }>('POST', '/api/hidden', body),
  lock: () => call<{ ok: true; lock: LockInfo }>('GET', '/api/hidden/lock'),
  lockSetup: (answer: Record<string, string>) => call<{ ok: true; pass: string; label: string; lock: LockInfo }>('POST', '/api/hidden/lock/setup', answer),
  lockUnlock: (answer: Record<string, string>) => call<{ ok: true; pass: string }>('POST', '/api/hidden/lock/unlock', answer),
  lockOff: (answer: Record<string, string>) => call<{ ok: true; lock: LockInfo }>('POST', '/api/hidden/lock/off', answer),
  /** keepalive: the token ends even when the page is going away. */
  lockRelease: () => call<{ ok: true }>('POST', '/api/hidden/lock/release', {}, { keepalive: true }),
};

/** The Hidden lock as this host sees it (GET /api/hidden/lock). */
export interface LockInfo { on: boolean; here: number; total: number; can: boolean; rpId: string; allow: string[]; devices: string[]; challenge: string; setup: string }

/** One hide or show (POST /api/hidden): a source rule, one item, or one board. */
export type HideBody =
  | { scope: 'source'; match: { harness?: string; repo?: string; host?: string }; hidden: boolean }
  | { scope: 'item'; type: PostView['kind']; host: string; workspace: string; id: string; hidden: boolean }
  | { scope: 'board'; boardId: string; hidden: boolean };
