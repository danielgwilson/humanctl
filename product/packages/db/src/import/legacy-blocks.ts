// Today's per-field post merge (lib/hub-store.ts postFromPayload),
// resolved at import so each post.put carries the whole block list, in the
// page's order: media, check, link, diff, chart, stats, progress, board.
// These are the imported block shapes (packages/api ImportedBlock); posts the
// new CLI sends use the new block format.
//
// Today's merge also cut text and lists to the page's limits (check 200,
// link 500, 8 pictures, 4 stats, 31 bars, diff 20,000 and more). The import
// keeps every value at full length: those limits apply to new posts only.
// Only today's validity rules stay (a check needs what and result, a link
// needs http, a chart needs 2 or more numbers of 0 or more).

import { obj, type J } from '../sql.ts';
import { isSafeName, strip } from './normalize.ts';

export interface LegacyBlocks { media: string[]; layout?: 'pages'; check?: J; link?: J; diff?: string; chart?: J; stats?: [string, string][]; progress?: J; board?: J }

const text = (v: unknown): string | undefined => (v === undefined || v === null ? undefined : String(v));

export function mergeBlocks(prev: LegacyBlocks | undefined, p: J): LegacyBlocks {
  const b: LegacyBlocks = prev ? { ...prev } : { media: [] };
  if (Array.isArray(p.media)) b.media = (p.media as unknown[]).map((m) => obj(m)?.artifact ?? m).filter(isSafeName);
  else if (Array.isArray(p.artifactIds)) b.media = (p.artifactIds as unknown[]).filter(isSafeName);
  const c = obj(p.check);
  if (c && typeof c.what === 'string' && typeof c.result === 'string') b.check = strip({ what: c.what, result: c.result, at: text(c.at) });
  const g = obj(p.progress); const done = Number(g?.done); const total = Number(g?.total);
  if (g && Number.isFinite(done) && Number.isFinite(total) && total > 0 && done >= 0) b.progress = strip({ done, total, label: text(g.label) });
  const l = obj(p.link);
  if (l && typeof l.url === 'string' && /^https?:\/\//.test(l.url)) b.link = strip({ url: l.url, label: text(l.label) });
  // Old ingest.jsonl posts name a board block `deck`; those lines stay readable.
  const k = obj(p.deck);
  if (k && isSafeName(k.id) && Number.isFinite(Number(k.cards))) b.board = { boardId: k.id, cards: Math.max(0, Math.floor(Number(k.cards))) };
  const ch = obj(p.chart);
  if (ch && Array.isArray(ch.values)) {
    const values = (ch.values as unknown[]).map((v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN));
    const labels = Array.isArray(ch.labels) ? (ch.labels as unknown[]) : [];
    if (values.length >= 2 && values.every((v) => Number.isFinite(v) && v >= 0)) b.chart = { unit: text(ch.unit) || '', values, labels: values.map((_, i) => text(labels[i]) || '') };
  }
  if (Array.isArray(p.stats)) {
    const given = (p.stats as unknown[]).filter((s): s is unknown[] => Array.isArray(s) && typeof s[0] === 'string' && typeof s[1] === 'string').map((s) => [String(s[0]), String(s[1])] as [string, string]);
    b.stats = given.length ? given : undefined;
  }
  // Today parses the diff (lib/hub-diff.ts) and keeps the last good one when the text has no hunk; the block keeps the text.
  if (typeof p.diff === 'string') b.diff = p.diff.trim() ? (/^@@ /m.test(p.diff) ? p.diff : b.diff) : undefined;
  if (p.shots === 'pages') b.layout = 'pages'; else if (p.shots === 'row') delete b.layout;
  return b;
}

export function blockList(b: LegacyBlocks): J[] {
  const out: J[] = [];
  if (b.media.length) out.push({ type: 'media', artifacts: b.media, layout: b.layout || 'row' });
  if (b.check) out.push({ type: 'check', ...b.check });
  if (b.link) out.push({ type: 'link', ...b.link });
  if (b.diff) out.push({ type: 'diff', text: b.diff });
  if (b.chart) out.push({ type: 'chart', ...b.chart });
  if (b.stats) out.push({ type: 'stats', items: b.stats });
  if (b.progress) out.push({ type: 'progress', ...b.progress });
  if (b.board) out.push({ type: 'board', ...b.board });
  return out;
}
