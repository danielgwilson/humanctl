// The owner's feed includes counts of hidden items, boards and pending requests for the Hidden indicator. Include
// the source rules only when the owner requests ?hidden=1.
// The list reports how many posts and boards each rule hides, then lists entries hidden by individual marks. Omit
// entries already covered by a rule or a hidden board. See reads/hidden.ts for visibility rules.

import type { HiddenList, HiddenSummary, PostView } from '@humanctl/api';
import { parseJson, Statements, waitsOnHim, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import type { Actor } from '../context.ts';
import { ASK_SUPERSEDED } from './asks.ts';
import { boardOfPost, boardRowHidden, hideMatchFrom, hideMatches, hideState, originOf, rowHidden, type HideMatch, type HideState } from './hidden.ts';

/** Only the person can request hidden feed items with ?hidden=1. */
export const showsHidden = (a: Actor, q: { hidden?: '0' | '1' | undefined }): boolean => a.kind === 'user' && q.hidden === '1';

/** Every post, note and ask row of the owner. */
function itemRows(db: DatabaseSync, ownerId: string): Row[] {
  const q = new Statements(db);
  return [
    ...q.all(`SELECT 'post' AS row_kind, * FROM posts WHERE owner_id = ?`, ownerId),
    ...q.all(`SELECT 'ask' AS row_kind, *, ${ASK_SUPERSEDED} AS superseded FROM asks WHERE owner_id = ?`, ownerId),
  ];
}

/**
 * Exclude an imported ask once a post replaces it (reads/asks.ts ASK_SUPERSEDED). The post inherits the owner's mark
 * via @humanctl/db askCarry and represents the ask in both the summary and the list.
 */
const onFeed = (r: Row): boolean => !(r.row_kind === 'ask' && r.superseded);

const waits = waitsOnHim;

function sourceRules(db: DatabaseSync, ownerId: string): Array<{ key: string; match: HideMatch; at: string }> {
  return new Statements(db).all(`SELECT key, match, set_at FROM hidden WHERE owner_id = ? AND scope = 'source' AND hidden = 1 ORDER BY set_at, key`, ownerId)
    .flatMap((r) => {
      const m = hideMatchFrom(parseJson<unknown>(r.match, null));
      return m ? [{ key: String(r.key), match: m, at: String(r.set_at) }] : [];
    });
}

/**
 * Tokens can list only their own host's entries and rules. To avoid disclosing repo names across machines, omit the
 * owner's rules that have no host and list the affected entries on this machine individually.
 */
const ofHost = (host: string | null | undefined) => (r: { host?: unknown }): boolean => !host || r.host === host;
const rulesFor = (db: DatabaseSync, ownerId: string, host: string | null | undefined) => sourceRules(db, ownerId).filter((r) => !host || r.match.host === host);

export function hiddenSummary(db: DatabaseSync, ownerId: string, showing: boolean, h: HideState = hideState(db, ownerId), host?: string | null): HiddenSummary {
  // The counts match the hidden feed, so an imported ask a later post stands for is not counted.
  const hidden = itemRows(db, ownerId).filter(onFeed).filter(ofHost(host)).filter((r) => rowHidden(h, r));
  const boards = new Statements(db).all('SELECT * FROM boards WHERE owner_id = ?', ownerId).filter(ofHost(host)).filter((r) => boardRowHidden(h, r)).length;
  return {
    showing,
    count: hidden.length,
    needsYou: hidden.filter(waits).length,
    boards,
    rules: showing ? rulesFor(db, ownerId, host).map((r) => r.match) : [],
  };
}

const KEY = /^(post|note|ask):([^/]+)\/([^/]+)\/(.+)$/;

export function hiddenList(db: DatabaseSync, ownerId: string, host?: string | null): HiddenList {
  const h = hideState(db, ownerId);
  const rules = rulesFor(db, ownerId, host);
  const items = itemRows(db, ownerId).filter(onFeed).filter(ofHost(host)).filter((r) => rowHidden(h, r));
  const boards = new Statements(db).all('SELECT * FROM boards WHERE owner_id = ? ORDER BY updated_at DESC, board_id', ownerId).filter(ofHost(host)).filter((r) => boardRowHidden(h, r));
  const byMark = new Set([...h.boards].filter(([, on]) => on).map(([id]) => id));
  // A board one by one: hidden by its own mark, or (a token's view) by a rule it does not see.
  const oneByOne = (b: Row): boolean => byMark.has(String(b.board_id)) || (!!host && !rules.some((r) => hideMatches(r.match, originOf(b))));
  return {
    sources: rules.map((r) => ({
      ...r,
      posts: items.filter((it) => hideMatches(r.match, originOf(it))).length,
      boards: boards.filter((b) => !byMark.has(String(b.board_id)) && hideMatches(r.match, originOf(b))).length,
    })),
    items: items
      .filter((it) => !rules.some((r) => hideMatches(r.match, originOf(it))) && !byMark.has(boardOfPost(it) ?? ''))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(a.item_key).localeCompare(String(b.item_key)))
      .flatMap((it) => {
        const m = KEY.exec(String(it.item_key));
        if (!m) return [];
        const o = originOf(it);
        const title = String((typeof it.title === 'string' && it.title) || (typeof it.body === 'string' && it.body) || m[4]).split('\n')[0]!.slice(0, 120);
        return [{ type: m[1] as 'post' | 'note' | 'ask', host: m[2]!, workspace: m[3]!, id: m[4]!, title, project: o.project ?? o.repo ?? null, at: String(it.created_at) }];
      }),
    boards: boards.filter(oneByOne).map((b) => ({ boardId: String(b.board_id), title: String(b.title || b.board_id) })),
  };
}

/** A post, note or ask view, flagged when the person has hidden it (only an answer asked with ?hidden=1 carries one). */
export const flagHidden = <T extends PostView>(view: T, hidden: boolean): T => (hidden ? { ...view, hidden: true } : view);
