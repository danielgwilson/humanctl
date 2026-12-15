// The feed half of the check: folds ingest.jsonl on its own, with today's
// rules written out again here rather than shared with the importer, and
// compares the fields a person reads with the projected rows, at full length:
// each post's title, summary, body, agent and status; each note's text and
// level; each ask's title and prompt; the text of every reply; the reactions
// on every item. A projected text shorter than its source is counted in
// `clipped` as well as reported: imported history is never shortened.

import { itemKey } from '../project.ts';
import type { Statements} from '../sql.ts';
import { obj, type J } from '../sql.ts';
import type { AppWrites } from './app-writes.ts';
import { numberedLines } from './feed.ts';
import { isSafeName, normalizeOrigin, safeHost, safeWorkspace } from './normalize.ts';

const STATUSES = ['fyi', 'review', 'blocked', 'done'];
const str = (v: unknown): string => String(v);

export interface FeedCounts { posts: number; notes: number; asks: number; artifacts: number; replies: number; reactions: number; inApp: number }

export function checkFeed(q: Statements, ownerId: string, ownerVoter: string, text: string, app: AppWrites, problem: (s: string) => void, clipped: Record<string, number>): FeedCounts {
  const posts = new Map<string, { title: string | null; summary: string | null; body: string | null; agent: string | null; status: string | null; id: string }>();
  const notes = new Map<string, { body: string; status: string }>();
  const asks = new Map<string, { title: string; prompt: string | null }>();
  const artifacts = new Set<string>();
  const replies = new Map<string, string[]>();
  const reactions = new Map<string, boolean>();
  for (const { raw } of numberedLines(text)) {
    let ev: J;
    try { ev = JSON.parse(raw) as J; } catch { continue; }
    if (!ev || typeof ev !== 'object' || !ev.origin || !ev.kind || !ev.id) continue;
    const o = normalizeOrigin(ev.origin) ?? (ev.origin as J);
    const p = obj(ev.payload) ?? {};
    const fromHub = o.host === 'hub';
    const own = (type: string, id: string): string => itemKey({ type, host: String(o.host), workspace: String(o.workspace), id });
    const target = (type: string, field: string): string => itemKey({
      type, host: fromHub && typeof p.host === 'string' ? safeHost(p.host) : String(o.host),
      workspace: fromHub && typeof p.workspace === 'string' ? safeWorkspace(p.workspace) : String(o.workspace), id: String(p[field] || p.id || ''),
    });
    const thread = ['post', 'ask', 'note', 'artifact'].includes(p.type as string) ? String(p.type) : 'post';
    const given = (k: string): boolean => p[k] !== undefined && p[k] !== null;
    switch (ev.kind) {
      case 'post': {
        if (!isSafeName(p.id)) break;
        const k = own('post', p.id);
        const prev = posts.get(k) ?? { title: null, summary: null, body: null, agent: null, status: null, id: p.id };
        const title = given('title') ? str(p.title) : '';
        posts.set(k, {
          id: p.id, title: title || prev.title, summary: given('summary') ? str(p.summary) : prev.summary,
          body: given('body') ? str(p.body) : prev.body, status: STATUSES.includes(p.status as string) ? String(p.status) : prev.status,
          agent: given('agent') ? str(p.agent) : (prev.agent || (typeof o.agent === 'string' ? o.agent : null)),
        });
        break;
      }
      case 'note':
        notes.set(own('note', isSafeName(p.id) ? p.id : String(ev.id)), { body: given('message') ? str(p.message) : '', status: STATUSES.includes(p.level as string) ? String(p.level) : 'fyi' });
        break;
      case 'ask.upsert':
        if (isSafeName(p.id)) asks.set(own('ask', p.id), { title: (given('title') ? str(p.title) : '') || p.id, prompt: given('prompt') ? str(p.prompt) : null });
        break;
      case 'artifact.put': {
        const m = obj(p.manifest) ?? p;
        if (isSafeName(m.id) && isSafeName(obj(m.render)?.entry)) artifacts.add(own('artifact', m.id));
        break;
      }
      case 'reply': {
        const words = typeof p.text === 'string' ? p.text : '';
        const v = fromHub ? obj(p.voice) : undefined;
        if (words.trim() || (v && typeof v.id === 'string' && /^[a-f0-9]{24}$/.test(v.id))) { const k = target(thread, 'itemId'); replies.set(k, [...(replies.get(k) ?? []), words]); }
        break;
      }
      case 'react': {
        const emoji = typeof p.emoji === 'string' ? p.emoji : '';
        if (!emoji.trim()) break;
        const by = fromHub ? ownerVoter : (given('agent') && str(p.agent) ? str(p.agent) : String(o.agent || o.harness || o.host));
        reactions.set(`${target(thread, 'itemId')}\n${emoji}\n${by}`, p.on !== false);
        break;
      }
    }
  }
  const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  // One field: equal, or shorter than the source (clipped), or otherwise different.
  const same = (what: string, field: string, got: unknown, want: string | null): void => {
    const g = s(got);
    if (g === want) return;
    if (g !== null && want !== null && g.length < want.length && want.startsWith(g)) {
      clipped[field] = (clipped[field] ?? 0) + 1;
      problem(`${what}: ${field.split('.')[1]} is shorter than its source (${g.length} of ${want.length} characters)`);
    } else problem(`${what}: ${field.split('.')[1]} differs from the source`);
  };
  // A post, note, ask or reaction the new app wrote last, and a reply written in the new app, is newer than the
  // source: counted in inApp and not compared (app-writes.ts).
  let inApp = 0;
  const skip = (k: string): boolean => { if (!app.items.has(k)) return false; inApp += 1; return true; };
  for (const [k, want] of posts) {
    // A post the app wrote last is still compared on every field the app's writes did not set.
    const set = app.items.has(k) ? (app.fields.get(k) ?? new Set<string>()) : new Set<string>();
    if (set.size) inApp += 1;
    const r = q.get(`SELECT title, summary, body, agent, status FROM posts WHERE owner_id = ? AND item_key = ? AND kind = 'post'`, ownerId, k);
    if (!r) { problem(`post ${k} has no row`); continue; }
    if (!set.has('title')) same(`post ${k}`, 'post.title', r.title, want.title ?? want.id);
    if (!set.has('summary')) same(`post ${k}`, 'post.summary', r.summary, want.summary);
    if (!set.has('body')) same(`post ${k}`, 'post.body', r.body, want.body);
    if (!set.has('agent')) same(`post ${k}`, 'post.agent', r.agent, want.agent);
    if (!set.has('status')) same(`post ${k}`, 'post.status', r.status, want.status);
  }
  for (const [k, want] of notes) {
    if (skip(k)) continue;
    const r = q.get(`SELECT body, status FROM posts WHERE owner_id = ? AND item_key = ? AND kind = 'note'`, ownerId, k);
    if (!r) { problem(`note ${k} has no row`); continue; }
    same(`note ${k}`, 'note.text', r.body, want.body);
    same(`note ${k}`, 'note.level', r.status, want.status);
  }
  for (const [k, want] of asks) {
    if (skip(k)) continue;
    const r = q.get('SELECT title, prompt FROM asks WHERE owner_id = ? AND item_key = ?', ownerId, k);
    if (!r) { problem(`ask ${k} has no row`); continue; }
    same(`ask ${k}`, 'ask.title', r.title, want.title);
    same(`ask ${k}`, 'ask.prompt', r.prompt, want.prompt);
  }
  for (const k of artifacts) if (!q.get('SELECT 1 AS ok FROM artifacts WHERE owner_id = ? AND item_key = ?', ownerId, k)) problem(`artifact ${k} has no row`);
  const gotReplies = new Map<string, string[]>();
  inApp += Number(q.get(`SELECT COUNT(*) AS n FROM replies r JOIN events e ON e.seq = r.seq WHERE r.owner_id = ? AND e.source NOT LIKE 'import:%'`, ownerId)?.n ?? 0);
  for (const r of q.all(`SELECT r.item_key, r.text FROM replies r JOIN events e ON e.seq = r.seq WHERE r.owner_id = ? AND e.source LIKE 'import:%' ORDER BY r.seq`, ownerId)) gotReplies.set(String(r.item_key), [...(gotReplies.get(String(r.item_key)) ?? []), String(r.text)]);
  for (const k of new Set([...replies.keys(), ...gotReplies.keys()])) {
    const want = replies.get(k) ?? []; const got = gotReplies.get(k) ?? [];
    if (want.length !== got.length) { problem(`replies on ${k}: ${got.length} rows, the source has ${want.length}`); continue; }
    want.forEach((w, i) => same(`reply ${i + 1} on ${k}`, 'reply.text', got[i], w));
  }
  const wantOn = new Set([...reactions].filter(([, on]) => on).map(([k]) => k));
  const gotOn = new Set(q.all('SELECT item_key, emoji, by FROM reactions WHERE owner_id = ?', ownerId).map((r) => `${String(r.item_key)}\n${String(r.emoji)}\n${String(r.by)}`));
  for (const k of new Set([...wantOn, ...gotOn])) if (!skip(k) && wantOn.has(k) !== gotOn.has(k)) problem(`reaction ${k.split('\n').join(' ')} differs from the source`);
  return { posts: posts.size, notes: notes.size, asks: asks.size, artifacts: artifacts.size, replies: [...replies.values()].reduce((a, b) => a + b.length, 0), reactions: wantOn.size, inApp };
}
