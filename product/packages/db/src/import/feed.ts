// Read one event per line from ingest.jsonl. Preserve lines that lack an event type or cannot be
// projected as raw records with a reason. Keep every text field at full length. API limits such as
// 300 characters for titles and 4,000 for bodies apply to new writes. Compare each event with its
// source and count shorter fields in `clipped` so the import check fails on truncation.

import fs from 'node:fs';
import path from 'node:path';

import type { ActorRef } from '../events.ts';
import { obj, type J } from '../sql.ts';
import { blockList, mergeBlocks, type LegacyBlocks } from './legacy-blocks.ts';
import { raw as rawOutcome, type ImportEvent, type Ledger, type Outcome, type RawCode } from './ledger.ts';
import { isSafeName, normalizeOrigin, safeHost, safeWorkspace, sha256, strip, THREAD_TYPES } from './normalize.ts';

/** A field as text, at full length. */
const full = (v: unknown): string | undefined => (v === undefined || v === null ? undefined : String(v));

/** Text fields of `built` (top level and one object down) that are shorter than the same field in `source`. */
export function shorterFields(source: J, built: J, prefix = ''): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(built)) {
    const was = source[k];
    if (typeof v === 'string' && was !== undefined && was !== null && typeof was !== 'object' && v.length < String(was).length) out.push(`${prefix}${k}`);
    else if (v && typeof v === 'object' && !Array.isArray(v) && obj(was)) out.push(...shorterFields(obj(was)!, v as J, `${prefix}${k}.`));
  }
  return out;
}

export interface FeedContext { ledger: Ledger; store: string; ownerId: string; ownerVoter: string; ownerName: string; artifactFiles: Set<string> }

export const FEED_FILE = 'ingest.jsonl';

/** The kind a log line is counted under: its `kind`, or why it has none. Shared with the check. */
export function feedKind(line: string): string {
  let ev: unknown;
  try { ev = JSON.parse(line); } catch { return '(not JSON)'; }
  const o = obj(ev);
  if (!o) return '(not an object)';
  return typeof o.kind === 'string' && o.kind ? o.kind : '(no kind)';
}

/** Splits a file into numbered lines, 1-based; empty lines keep their numbers but are not records. */
export function numberedLines(text: string): { line: number; raw: string }[] {
  const out: { line: number; raw: string }[] = [];
  text.split('\n').forEach((raw, i) => { if (raw) out.push({ line: i + 1, raw }); });
  return out;
}

export function importFeed(ctx: FeedContext): void {
  const { ledger, store, ownerId, ownerVoter, ownerName } = ctx;
  let text: string;
  try { text = fs.readFileSync(path.join(store, FEED_FILE), 'utf8'); } catch { text = ''; }
  const human: ActorRef = `user:${ownerId}`;
  const posts = new Map<string, LegacyBlocks>();
  let linked = false;
  for (const { line, raw } of numberedLines(text)) {
    const rec = { file: FEED_FILE, line, raw, kind: feedKind(raw) };
    const out = translate(raw);
    ledger.record(rec, out);
  }
  if (!linked) linkOwner(new Date(0).toISOString());

  function linkOwner(at: string): void {
    ledger.emit({ type: 'voter.link', key: `owner-voter:${ownerVoter}`, actor: 'system', source: 'import:hub-log', origin: null, at, payload: { voterId: ownerVoter, userId: ownerId, name: ownerName } });
    linked = true;
  }

  function translate(line: string): Outcome {
    let ev: J;
    try { ev = JSON.parse(line) as J; } catch { return rawOutcome('not-json', 'not JSON (a torn write)'); }
    if (!ev || typeof ev !== 'object' || !ev.origin || !ev.kind || !ev.id) return rawOutcome('malformed', 'no kind, id or origin');
    const origin = normalizeOrigin(ev.origin) ?? (ev.origin as J);
    const kind = String(ev.kind); const ts = String(ev.ts); const p = obj(ev.payload) ?? {};
    const fromHub = origin.host === 'hub';
    const base = { key: `hub-log:${String(origin.host)}:${kind}:${String(ev.id)}:${ts}`, actor: (fromHub ? human : `machine:${String(origin.host)}`) as ActorRef, source: 'import:hub-log', origin, at: ts };
    if (!linked) linkOwner(ts);
    const emit = (type: string, payload: J, source: J = p): Outcome => {
      for (const f of shorterFields(source, payload)) ledger.clipped(`${kind}.${f}`);
      return ledger.emit({ ...base, type, payload } satisfies ImportEvent);
    };
    const raw = (code: RawCode, reason: string): Outcome => rawOutcome(code, reason);
    const own = (type: string, id: string): J => ({ type, host: String(origin.host), workspace: String(origin.workspace), id });
    const target = (type: string, field: string): J => ({
      type,
      host: fromHub && typeof p.host === 'string' ? safeHost(p.host) : String(origin.host),
      workspace: fromHub && typeof p.workspace === 'string' ? safeWorkspace(p.workspace) : String(origin.workspace),
      id: String(p[field] || p.id || ''),
    });
    const threadType = THREAD_TYPES.includes(p.type as string) ? String(p.type) : 'post';
    const agentName = fromHub ? undefined : full(p.agent) || (origin.agent as string | undefined) || (origin.harness as string | undefined) || String(origin.host);
    const has = (f: string): boolean => p[f] !== undefined && p[f] !== null;
    switch (kind) {
      case 'post': {
        if (!isSafeName(p.id)) return raw('unsafe-id', 'post id is not a safe name');
        const item = own('post', p.id);
        const k = `${String(item.host)}/${String(item.workspace)}/${p.id}`;
        const b = mergeBlocks(posts.get(k), p); posts.set(k, b);
        return emit('post.put', strip({
          item, title: has('title') ? full(p.title) : undefined, summary: has('summary') ? full(p.summary) : undefined,
          body: has('body') ? full(p.body) : undefined, agent: has('agent') ? full(p.agent) : undefined,
          status: typeof p.status === 'string' ? p.status : undefined, blocks: blockList(b),
          createdAt: typeof p.createdAt === 'string' ? p.createdAt : undefined, hidden: typeof p.hidden === 'boolean' ? p.hidden : undefined,
        }));
      }
      case 'note': {
        const id = isSafeName(p.id) ? p.id : String(ev.id);
        return emit('note.put', strip({
          item: own('note', id), level: ['fyi', 'review', 'blocked', 'done'].includes(p.level as string) ? String(p.level) : 'fyi',
          message: full(p.message) || '', ts: typeof p.ts === 'string' ? p.ts : ts, session: full(p.session) || (origin.session as string | undefined),
          repo: full(p.repo), cwd: full(p.cwd), agent: full(p.agent),
          artifactIds: Array.isArray(p.artifactIds) ? (p.artifactIds as unknown[]).filter(isSafeName) : [], hidden: typeof p.hidden === 'boolean' ? p.hidden : undefined,
        }));
      }
      case 'note.ack': case 'post.ack':
        return emit('post.seen', { item: target(kind === 'note.ack' ? 'note' : 'post', kind === 'note.ack' ? 'noteId' : 'postId'), on: p.on !== false });
      case 'ask.upsert': {
        if (!isSafeName(p.id)) return raw('unsafe-id', 'ask id is not a safe name');
        const r = obj(p.response) ?? {};
        const given = r.options ?? p.options;
        const opts = (Array.isArray(given) ? (given as unknown[]) : []).map(obj)
          .filter((o): o is J => !!o && typeof o.id === 'string' && typeof o.label === 'string')
          .map((o) => strip({ id: String(o.id), label: String(o.label), description: full(o.description), recommended: o.recommended === true }));
        const a = obj(r.answer); const c = obj(p.close);
        const actor = a ? full(a.actor) || 'human' : undefined;
        return emit('ask.put', strip({
          item: own('ask', p.id), title: full(p.title) || p.id, prompt: full(p.prompt), summary: full(p.summary),
          status: typeof p.status === 'string' ? p.status : undefined, escalation: typeof p.escalation === 'string' ? p.escalation : undefined,
          reason: full(p.reason), unblocks: full(p.unblocks), whyNow: full(p.whyNow), ifIgnored: full(p.ifIgnored),
          options: opts, recommendedBy: typeof r.recommendedBy === 'string' ? r.recommendedBy : undefined,
          answer: a && typeof a.answeredAt === 'string' ? strip({ choiceId: full(a.choiceId), note: full(a.note), answeredAt: a.answeredAt, actor, voterId: actor === 'human' ? ownerVoter : `agent:${actor ?? ''}` }) : undefined,
          close: c && typeof c.closedAt === 'string' ? strip({ status: full(c.status) || 'closed', proceededWith: full(c.proceededWith), note: full(c.note), closedAt: c.closedAt }) : undefined,
          artifactIds: Array.isArray(p.artifactIds) ? (p.artifactIds as unknown[]).filter(isSafeName) : [],
          createdAt: typeof p.createdAt === 'string' ? p.createdAt : undefined, updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : undefined,
          hidden: typeof p.hidden === 'boolean' ? p.hidden : undefined,
        }));
      }
      case 'ask.answer': {
        const actor = full(p.actor) || 'human';
        return emit('ask.answer', strip({ item: target('ask', 'askId'), choiceId: full(p.choiceId), note: full(p.note), actor, voterId: actor === 'human' ? ownerVoter : `agent:${actor}` }));
      }
      case 'ask.close':
        return emit('ask.close', strip({ item: target('ask', 'askId'), status: ['withdrawn', 'deleted', 'expired', 'closed'].includes(p.status as string) ? String(p.status) : 'closed', proceededWith: full(p.proceededWith), note: full(p.note) }));
      case 'artifact.put': {
        const m = obj(p.manifest) ?? p; const render = obj(m.render);
        if (!isSafeName(m.id) || !isSafeName(render?.entry)) return raw('unsafe-id', 'artifact id or entry is not a safe name');
        const entry = String(render!.entry);
        const w = Number(render!.w); const h = Number(render!.h);
        const size = render!.type === 'image' && Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 65535 && h <= 65535 ? { w, h } : {};
        const file = path.join(store, 'artifacts', String(origin.host), String(origin.workspace), m.id, entry);
        let body: J | undefined;
        try { const buf = fs.readFileSync(file); body = { bytes: buf.length, sha256: sha256(buf) }; ctx.artifactFiles.add(file); } catch { /* the quota removed it, or it was never written; the row says so with a NULL body */ }
        return emit('artifact.put', strip({
          item: own('artifact', m.id), title: full(m.title) || m.id, kind: full(m.kind) || 'preview', summary: full(m.summary),
          render: { type: full(render!.type) || 'file', entry, ...size }, updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : undefined, body,
        }), m);
      }
      case 'reply': {
        const words = typeof p.text === 'string' ? p.text : '';
        const v = fromHub ? obj(p.voice) : undefined;
        const voice = v && typeof v.id === 'string' && /^[a-f0-9]{24}$/.test(v.id)
          ? { id: v.id, seconds: typeof v.seconds === 'number' && Number.isFinite(v.seconds) ? v.seconds : 0, peaks: typeof v.peaks === 'string' ? v.peaks : '' }
          : undefined;
        if (!words.trim() && !voice) return raw('empty', 'reply with no text and no voice');
        return emit('reply.add', strip({ item: target(threadType, 'itemId'), text: words, voice, from: fromHub ? 'human' : 'agent', name: agentName, authorUserId: fromHub ? ownerId : undefined }));
      }
      case 'react': {
        const emoji = typeof p.emoji === 'string' ? p.emoji : '';
        if (!emoji.trim()) return raw('empty', 'reaction with no emoji');
        return emit('reaction.set', { item: target(threadType, 'itemId'), emoji, on: p.on !== false, by: fromHub ? ownerVoter : agentName });
      }
      case 'hide': {
        const on = p.hidden !== false;
        if (p.scope === 'source') {
          const mr = obj(p.match) ?? {}; const m: J = {};
          for (const f of ['harness', 'repo', 'host']) { const v = typeof mr[f] === 'string' ? (mr[f] as string) : ''; if (v.trim()) m[f] = f === 'host' ? safeHost(v) : v; }
          if (!m.harness && !m.repo && !m.host) return raw('malformed', 'hide rule on a source with no match');
          if (!fromHub) m.host = origin.host;
          return emit('hide.set', { scope: 'source', key: `harness=${String(m.harness ?? '')}|repo=${String(m.repo ?? '')}|host=${String(m.host ?? '')}`, match: m, hidden: on });
        }
        // Old ingest.jsonl hide lines use scope `deck` and field `deck`; those lines stay readable.
        if (p.scope === 'deck') {
          if (typeof p.deck !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(p.deck)) return raw('unsafe-id', 'hide on a board id today cannot hide');
          return emit('hide.set', { scope: 'board', key: p.deck, hidden: on });
        }
        if (p.scope === 'item') {
          const t = target(threadType, 'itemId');
          if (!isSafeName(t.id)) return raw('unsafe-id', 'hide on an item id that is not a safe name');
          return emit('hide.set', { scope: 'item', key: `${String(t.type)}:${String(t.host)}/${String(t.workspace)}/${String(t.id)}`, hidden: on });
        }
        return raw('malformed', 'hide with an unknown scope');
      }
      case 'machine': {
        const host = safeHost(typeof p.host === 'string' && p.host.trim() ? p.host : origin.host);
        if (host === 'hub' || host === 'unknown-host') return raw('malformed', 'machine name for host hub or unknown-host');
        return emit('machine.set', strip({ host, name: typeof p.name === 'string' ? p.name : undefined, color: typeof p.color === 'string' ? p.color : undefined }));
      }
      case 'mark': {
        const t = target(threadType, 'itemId');
        if (!['saved', 'pinned', 'snoozed'].includes(p.mark as string) || !isSafeName(t.id)) return raw('malformed', 'unknown mark or an unsafe item id');
        return emit('mark.set', strip({ item: t, mark: p.mark, on: p.on !== false, until: typeof p.until === 'string' ? p.until : undefined }));
      }
      case 'digest':
        return raw('cache', 'session digest; digests are a cache (machine_digests), not events');
      default:
        return raw('no-event-type', `kind "${kind.slice(0, 40)}" has no event type yet`);
    }
  }
}
