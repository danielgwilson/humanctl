// When an imported post and ask share an ID, carry missing marks to the post as system events exactly once (src/ask-carry.ts).

import fs from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkImport, importStore, openDataFolder, reproject } from '../src/index.ts';
import { OWNER, tempDir } from './fixture.ts';

const HOME0 = process.env.HOME;
beforeAll(() => { process.env.HOME = tempDir('home'); });
afterAll(() => { process.env.HOME = HOME0; });

const T = (m: number): string => new Date(Date.UTC(2026, 10, 20, 10, m)).toISOString();
const origin = { host: 'mac', workspace: 'repo-a', harness: 'claude', session: 's1' };
const hub = { host: 'hub', workspace: 'hub' };
const line = (kind: string, id: string, ts: string, payload: Record<string, unknown>, o: Record<string, unknown> = origin): string => JSON.stringify({ kind, id, ts, origin: o, payload });
const on = (itemId: string, type = 'ask') => ({ type, host: 'mac', workspace: 'repo-a', itemId });

function store(): string {
  const dir = tempDir('carry');
  const s = path.join(dir, 'store');
  fs.mkdirSync(s, { recursive: true });
  fs.writeFileSync(path.join(s, 'ingest.jsonl'), [
    // For dup, the post precedes an ask with the same ID. The user hides, pins and saves the ask.
    line('post', 'p-dup', T(1), { id: 'dup', title: 'A post', status: 'review' }),
    line('ask.upsert', 'q-dup', T(2), { id: 'dup', title: 'An ask at the same id', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }),
    line('hide', 'h-dup', T(3), { scope: 'item', ...on('dup'), hidden: true }, hub),
    line('mark', 'k-dup', T(4), { ...on('dup'), mark: 'pinned' }, hub),
    // For own, the user hides the ask but explicitly shows the post. Preserve the mark on the post.
    line('post', 'p-own', T(5), { id: 'own', title: 'Another post', status: 'review' }),
    line('ask.upsert', 'q-own', T(6), { id: 'own', title: 'Another ask', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }),
    line('hide', 'h-own', T(7), { scope: 'item', ...on('own'), hidden: true }, hub),
    line('hide', 'h-own-post', T(8), { scope: 'item', ...on('own', 'post'), hidden: false }, hub),
  ].join('\n') + '\n');
  return s;
}

describe("an import of today's store with a post and an ask at one id", () => {
  it('transfers hide and pin as system events once and preserves the existing post mark', () => {
    const s = store();
    const folder = openDataFolder(path.join(path.dirname(s), 'data'));
    const r = importStore(folder.db, folder.blobs, { store: s, owner: OWNER });
    const db = folder.db;
    const hide = (key: string) => db.prepare(`SELECT hidden FROM hidden WHERE scope = 'item' AND key = ?`).get(key);
    expect(hide('post:mac/repo-a/dup')).toEqual({ hidden: 1 });
    expect(hide('post:mac/repo-a/own')).toEqual({ hidden: 0 });
    expect(db.prepare(`SELECT pinned_at FROM marks WHERE item_key = 'post:mac/repo-a/dup'`).get()).toEqual({ pinned_at: T(4) });
    const carried = db.prepare(`SELECT type, actor, auth, json_extract(payload, '$.key') AS k, json_extract(payload, '$.mark') AS m FROM events WHERE source = 'import:carry' ORDER BY seq`).all();
    expect(carried).toEqual([
      { type: 'hide.set', actor: 'system', auth: 'system', k: 'post:mac/repo-a/dup', m: null },
      { type: 'mark.set', actor: 'system', auth: 'system', k: null, m: 'pinned' },
    ]);
    // The check against the source still passes, and the projections rebuild from events alone.
    expect(checkImport(db, folder.blobs, s, r.ownerId, r.ownerVoter).problems).toEqual([]);
    const before = db.prepare(`SELECT key, hidden FROM hidden ORDER BY key`).all();
    reproject(db);
    expect(db.prepare(`SELECT key, hidden FROM hidden ORDER BY key`).all()).toEqual(before);
    // A second import of the same copy adds nothing.
    expect(importStore(db, folder.blobs, { store: s, owner: OWNER }).tally.added).toBe(0);
  });
});
