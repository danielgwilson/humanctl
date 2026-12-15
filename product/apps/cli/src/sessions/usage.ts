// Per-session usage (context fill and spend) and the model, read-only (today's
// lib/sessions.ts readUsage and the model half of readRowExtras).

import fs from 'node:fs';

import { contextWindowFor, priceFor } from './pricing.ts';
import { parse, prop, readBytesRaw, readSlice, text, type Harness, type Obj } from './read.ts';

export interface UsageInfo {
  harness: Harness | string;
  model: string;
  metered: boolean;
  costUSD: number | null;
  apiEquivUSD: number | null;
  contextWindow?: number | null;
  contextTokens?: number;
  contextPct?: number | null;
  tokens: { input?: number; output?: number; cacheRead?: number; cacheCreate?: number; cached?: number; reasoning?: number; total: number };
}

/** A token count as the transcript writes it: a number, else 0. */
const count = (v: unknown): number => (typeof v === 'number' && v ? v : 0);

const usageCache = new Map<string, UsageInfo>();

// Claude records usage per assistant message, so a whole-session total needs
// every line of the transcript; any single-ended bounded read undercounts once
// the file outgrows the cap. Transcripts are append-only, so the whole file is
// folded into running sums once, and later calls in the same process extend
// those sums by exactly the appended bytes.
//
// Two invariants make that safe:
//   - Offsets are line-aligned BYTES. A partially flushed trailing line is left
//     unconsumed and carried into the next read, so a line is never counted as
//     two halves. ('\n' = 0x0a never appears inside a multibyte UTF-8
//     sequence, so slicing at newline bytes is codepoint-safe.)
//   - An inode change (rotation) or a size shrink (truncation) means the sums no
//     longer describe the file. They are discarded and the file is re-scanned
//     from byte 0.
//
// Cost is summed into PER-MODEL buckets and priced bucket by bucket, so a
// session that ran Opus and then Haiku is never priced end to end at one rate.
// A `sessions push --every` process re-reads only the appended bytes on each
// push; a new process re-scans from 0.
const USAGE_CHUNK = 4 * 1024 * 1024;   // forward read unit
const USAGE_CURSOR_CAP = 128;          // LRU bound on tracked files

interface UsageBucket { inT: number; out: number; cr: number; cc: number }
interface UsageCursor {
  ino: number;
  offset: number;    // line-aligned byte offset already folded into byModel
  lastSize: number;
  model: string;     // model in effect at `offset`, carried across chunks and calls
  lastCtx: number;
  byModel: Map<string, UsageBucket>;
}
const usageCursors = new Map<string, UsageCursor>(); // file -> cursor (insertion-ordered = LRU)

function bucketFor(cur: UsageCursor, model: string): UsageBucket {
  let b = cur.byModel.get(model);
  if (!b) { b = { inT: 0, out: 0, cr: 0, cc: 0 }; cur.byModel.set(model, b); }
  return b;
}

// Forward, chunked, line-aligned scan of [cur.offset, end): parses complete
// lines only, folds them into the cursor's per-model sums, and moves
// cur.offset to the byte after the last consumed newline.
function usageScanForward(file: string, cur: UsageCursor, end: number, chunkBytes?: number): void {
  const chunk = chunkBytes || USAGE_CHUNK;
  let pos = cur.offset;
  let carry: Buffer = Buffer.alloc(0);
  while (pos < end) {
    const want = Math.min(chunk, end - pos);
    const buf = readBytesRaw(file, pos, want);
    if (!buf.length) break;
    pos += buf.length;
    const region: Buffer = carry.length ? Buffer.concat([carry, buf]) : buf;
    const nl = region.lastIndexOf(0x0a);
    if (nl < 0) { carry = region; if (buf.length < want) break; continue; } // no complete line yet
    carry = region.subarray(nl + 1); // partial trailing line waits for its newline
    for (const ln of region.subarray(0, nl + 1).toString('utf8').split('\n')) {
      // Cheap pre-filter: a contributing line must serialize message.usage, and
      // most transcript bytes are tool results that never do.
      if (!ln || ln.indexOf('"usage"') < 0) continue;
      const o = parse(ln);
      const m = o && o.message;
      const u = prop(m, 'usage');
      if (!m || prop(m, 'role') !== 'assistant' || !u) continue;
      const model = prop(m, 'model');
      if (model) cur.model = String(model); // a line without a model inherits the one in effect
      const b = bucketFor(cur, cur.model);
      const inT = count(prop(u, 'input_tokens')), out = count(prop(u, 'output_tokens'));
      const cr = count(prop(u, 'cache_read_input_tokens')), cc = count(prop(u, 'cache_creation_input_tokens'));
      b.inT += inT; b.out += out; b.cr += cr; b.cc += cc;
      // the last assistant turn's input is the live context-window occupancy
      cur.lastCtx = inT + cr + cc;
    }
    cur.offset = pos - carry.length;
    if (buf.length < want) break; // file shrank mid-scan; the next call's stat resets it
  }
}

export function readClaudeUsage(file: string, opts: { chunkBytes?: number } = {}): UsageInfo {
  let st: fs.Stats | null;
  try { st = fs.statSync(file); } catch { st = null; }
  let cur = st ? usageCursors.get(file) : undefined;
  if (st) {
    if (!cur || cur.ino !== st.ino || st.size < cur.lastSize || st.size < cur.offset) {
      cur = { ino: st.ino, offset: 0, lastSize: 0, model: '', lastCtx: 0, byModel: new Map() }; // first sight, rotation, or truncation
    }
    if (st.size > cur.offset) {
      try { usageScanForward(file, cur, st.size, opts.chunkBytes); } catch { /* partial totals beat none */ }
    }
    cur.lastSize = st.size;
    usageCursors.delete(file); usageCursors.set(file, cur); // reinsert at the tail: LRU
    if (usageCursors.size > USAGE_CURSOR_CAP) {
      const oldest = usageCursors.keys().next().value;
      if (oldest !== undefined) usageCursors.delete(oldest);
    }
  }
  let inT = 0, out = 0, cr = 0, cc = 0, costUSD = 0;
  if (cur) {
    for (const [model, b] of cur.byModel) {
      const p = priceFor(model); // each model priced at its own rate
      costUSD += (b.inT * p.in + b.out * p.out + b.cr * p.cacheRead + b.cc * p.cacheWrite) / 1e6;
      inT += b.inT; out += b.out; cr += b.cr; cc += b.cc;
    }
  }
  const model = cur ? cur.model : '';
  const lastCtx = cur ? cur.lastCtx : 0;
  const ctxWin = contextWindowFor(model);
  return { harness: 'claude-code', model, metered: true, costUSD, apiEquivUSD: null,
    contextWindow: ctxWin, contextTokens: lastCtx, contextPct: ctxWin ? Math.min(100, Math.round((lastCtx / ctxWin) * 100)) : null,
    tokens: { input: inT, output: out, cacheRead: cr, cacheCreate: cc, total: inT + out + cr + cc } };
}

function readCodexUsage(file: string): UsageInfo {
  const tail = readSlice(file, 1024 * 1024, true).split('\n');
  let last: unknown = null;
  for (let i = tail.length - 1; i >= 0; i--) {
    const o = parse(tail[i]!);
    const p: unknown = o && (o.payload || o);
    if (p && prop(p, 'type') === 'token_count') { last = p; break; }
  }
  const info = prop(last, 'info');
  if (!last || !info) {
    return { harness: 'codex', model: '', metered: false, costUSD: null, apiEquivUSD: null, tokens: { total: 0 } };
  }
  const tu: unknown = prop(info, 'total_token_usage') || {};
  const lu: unknown = prop(info, 'last_token_usage') || {};
  const inT = count(prop(tu, 'input_tokens')), out = count(prop(tu, 'output_tokens')), cached = count(prop(tu, 'cached_input_tokens')), reasoning = count(prop(tu, 'reasoning_output_tokens'));
  const p = priceFor('codex');
  const freshIn = Math.max(0, inT - cached);
  const apiEquivUSD = (freshIn * p.in + cached * p.cacheRead + out * p.out) / 1e6;
  const ctxWin = count(prop(info, 'model_context_window')) || null;
  const ctxTokens = count(prop(lu, 'input_tokens')); // last turn's input = live window occupancy
  return { harness: 'codex', model: text(prop(info, 'model')), metered: false, costUSD: null, apiEquivUSD,
    contextWindow: ctxWin, contextTokens: ctxTokens,
    contextPct: ctxWin ? Math.min(100, Math.round((ctxTokens / ctxWin) * 100)) : null,
    tokens: { input: inT, cached, output: out, reasoning, total: count(prop(tu, 'total_tokens')) } };
}

// Per-session usage. Cached by (path, mtime, size); on a miss for Claude the
// per-file cursor reads only the appended bytes.
export function readUsage(file: string, harness: Harness | string): UsageInfo | null {
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { return null; }
  const key = `${file}:${st.mtimeMs}:${st.size}`;
  const cached = usageCache.get(key);
  if (cached) return cached;
  const claude = harness === 'claude-code' || file.includes('/.claude/');
  const result = claude ? readClaudeUsage(file) : readCodexUsage(file);
  usageCache.set(key, result);
  if (usageCache.size > 800) usageCache.clear();
  return result;
}

const modelCache = new Map<string, string>();

// The model a session last ran, from its tail: Claude's message.model, Codex's
// turn_context. null when the file cannot be read (then the usage model is used).
export function readModel(file: string, harness: Harness | string): string | null {
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { return null; }
  const key = `${file}:${st.mtimeMs}:${st.size}`;
  const cached = modelCache.get(key);
  if (cached !== undefined) return cached;
  const claude = harness === 'claude-code' || file.includes('/.claude/');
  // Codex logs are dense (token_count and function events): read a larger tail there.
  const tailBytes = claude ? 768 * 1024 : 3 * 1024 * 1024;
  const lines = readSlice(file, tailBytes, true).split('\n');
  if (lines.length) lines.shift(); // drop the possibly-partial first line of the tail
  let model = '';
  for (const ln of lines) {
    if (!ln) continue;
    const o: Obj | null = parse(ln);
    if (!o) continue;
    if (claude) {
      if (o.type === 'custom-title' && o.customTitle) continue;
      if (o.type === 'attachment' && o.attachment) continue;
      const m = o.message;
      if (!m) continue;
      const mm = prop(m, 'model');
      if (mm) model = String(mm);
    } else if (o.type === 'turn_context') {
      const pm = prop(o.payload || {}, 'model');
      if (pm) model = String(pm);
    }
  }
  modelCache.set(key, model);
  if (modelCache.size > 800) modelCache.clear();
  return model;
}
