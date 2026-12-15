// Share visibility rules across the feed, Needs you, posts, boards, Taste badge, live stream and files.
//
// - An item's own mark wins either way (written hidden, or marked to show against its source's rule).
// - With no mark, a board's feed post follows the board's mark.
// - With neither, any rule on the item's source hides it. A rule names harness, repo and host; every field it
//   names must match, and `repo` matches the origin's repo or its project (the name the page shows).
// - A board follows its own mark, else a rule on the source that put it.
// Routes decide separately whether the caller may view hidden content.

import { parseJson, Statements, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

export interface HideMatch { harness?: string; repo?: string; host?: string }
export interface Origin { harness?: string; repo?: string; project?: string; host?: string }
export interface HideState {
  /** item_key (post:host/ws/id, ask:..., note:..., artifact:...) to its own mark: true hidden, false shown. */
  items: Map<string, boolean>;
  /** board id to its own mark. */
  boards: Map<string, boolean>;
  rules: HideMatch[];
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** A source rule needs at least one usable field. */
export function hideMatchFrom(raw: unknown): HideMatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const m: HideMatch = {};
  for (const k of ['harness', 'repo', 'host'] as const) {
    const v = str(r[k])?.slice(0, 128);
    if (v) m[k] = v;
  }
  return m.harness || m.repo || m.host ? m : null;
}

export function hideMatches(m: HideMatch, o: Origin | undefined): boolean {
  if (!o) return false;
  return (!m.harness || m.harness === o.harness) && (!m.repo || m.repo === o.repo || m.repo === o.project) && (!m.host || m.host === o.host);
}

export function itemHidden(h: HideState, key: string, origin: Origin | undefined, boardId?: string): boolean {
  const own = h.items.get(key);
  if (own !== undefined) return own;
  if (boardId) {
    const b = h.boards.get(boardId);
    if (b !== undefined) return b;
  }
  return h.rules.some((m) => hideMatches(m, origin));
}

export function boardHidden(h: HideState, board: { id: string; origin?: Origin | undefined }): boolean {
  const own = h.boards.get(board.id);
  if (own !== undefined) return own;
  return h.rules.some((m) => hideMatches(m, board.origin));
}

export function hideState(db: DatabaseSync, ownerId: string): HideState {
  const h: HideState = { items: new Map(), boards: new Map(), rules: [] };
  for (const r of new Statements(db).all('SELECT scope, key, match, hidden FROM hidden WHERE owner_id = ?', ownerId)) {
    const on = Number(r.hidden) === 1;
    if (r.scope === 'item') h.items.set(String(r.key), on);
    else if (r.scope === 'board') h.boards.set(String(r.key), on);
    else if (r.scope === 'source' && on) {
      const m = hideMatchFrom(parseJson<unknown>(r.match, null));
      if (m) h.rules.push(m);
    }
  }
  return h;
}

/** An item's or a board's origin as stored, with the row's own host when the origin leaves it out. */
export function originOf(r: Row): Origin {
  const o = parseJson<Record<string, unknown>>(r.origin, {});
  const out: Origin = {};
  const harness = str(o.harness); const repo = str(o.repo); const project = str(o.project); const host = str(o.host) ?? str(r.host);
  if (harness) out.harness = harness;
  if (repo) out.repo = repo;
  if (project) out.project = project;
  if (host) out.host = host;
  return out;
}

/** The board referenced by a feed post, including imported posts. */
export function boardOfPost(r: Row): string | undefined {
  const blocks = parseJson<unknown[]>(r.blocks, []);
  for (const b of blocks) {
    if (b && typeof b === 'object' && (b as Record<string, unknown>).type === 'board') return str((b as Record<string, unknown>).boardId);
  }
  return undefined;
}

/** A posts, notes or asks row. */
export const rowHidden = (h: HideState, r: Row): boolean => itemHidden(h, String(r.item_key), originOf(r), r.blocks === undefined ? undefined : boardOfPost(r));

/** A boards row. */
export const boardRowHidden = (h: HideState, r: Row): boolean => boardHidden(h, { id: String(r.board_id), origin: originOf(r) });

/**
 * An artifact is hidden when its own mark or its source's rule hides it, or when every post or ask that shows it is
 * hidden: a link to a picture must not show what its post hides. One that a visible item also shows stays readable,
 * since that item shows it anyway and must not show a broken picture.
 */
export function artifactHidden(db: DatabaseSync, h: HideState, ownerId: string, host: string, workspace: string, id: string, origin: Origin | undefined): boolean {
  if (itemHidden(h, `artifact:${host}/${workspace}/${id}`, origin)) return true;
  const q = new Statements(db);
  // The id as it sits quoted in the stored JSON, with LIKE's own characters escaped: an id with "_" must match.
  const like = `%"${id.replace(/[\\%_]/g, '\\$&')}"%`;
  const users = [
    ...q.all("SELECT item_key, origin, host, blocks FROM posts WHERE owner_id = ? AND host = ? AND workspace = ? AND blocks LIKE ? ESCAPE '\\'", ownerId, host, workspace, like)
      // An imported media block uses artifact ids. Image, images and page blocks reference files by path.
      .filter((r) => parseJson<Array<{ type?: string; artifacts?: unknown; path?: unknown; paths?: unknown }>>(r.blocks, []).some((b) =>
        (b.type === 'media' && Array.isArray(b.artifacts) && b.artifacts.includes(id))
        || ((b.type === 'image' || b.type === 'page') && b.path === id)
        || (b.type === 'images' && Array.isArray(b.paths) && b.paths.includes(id)))),
    ...q.all("SELECT item_key, origin, host, artifact_ids FROM asks WHERE owner_id = ? AND host = ? AND workspace = ? AND artifact_ids LIKE ? ESCAPE '\\'", ownerId, host, workspace, like)
      .filter((r) => parseJson<unknown[]>(r.artifact_ids, []).includes(id)),
  ];
  return users.length > 0 && users.every((r) => rowHidden(h, r));
}
