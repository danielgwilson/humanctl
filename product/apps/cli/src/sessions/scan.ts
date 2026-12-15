// Recent top-level sessions across Codex and Claude Code (today's
// lib/sessions.ts listRecent with usage). Read-only: it scans local
// transcripts and never writes or sends anything.

import fs from 'node:fs';
import path from 'node:path';

import { deriveNeedState, isClaudeOneShot, readNeedSignals, type SessionState, type SessionTier } from './need.ts';
import { harnesses, isBoilerplate, parse, prop, readSlice, text, textOf, walkJsonl, type Harness } from './read.ts';
import { readModel, readUsage } from './usage.ts';

const HEAD_BYTES = 256 * 1024; // enough for session meta and the first real prompt

// Codex auto-spawns subagent sub-threads (and headless `codex exec` runs) as
// top-level rollout files. They are not human-driven sessions, so they count
// as automation and stay out. Newer Codex versions also stamp session_meta with
// thread_source ("user", "subagent", "automation"), which catches scheduled
// automation runs directly, without the prompt-shape check in metaFor.
function isCodexAutomation(meta: unknown): boolean {
  if (!meta) return false;
  if (prop(meta, 'parent_thread_id')) return true;
  if (prop(meta, 'agent_role') || prop(meta, 'agent_nickname')) return true;
  const source = prop(meta, 'source');
  if (source && typeof source === 'object' && prop(source, 'subagent')) return true;
  if (prop(meta, 'originator') === 'codex_exec' || source === 'exec') return true;
  if (prop(meta, 'thread_source') === 'subagent' || prop(meta, 'thread_source') === 'automation') return true;
  return false;
}

interface MetaResult { cwd: string; title: string; automation: boolean }

// Memoized by (path, mtime, size): the head changes only when the file does.
const metaCache = new Map<string, MetaResult>();

function metaFor(file: string, harness: Harness, st: fs.Stats | null): MetaResult {
  const ckey = st ? `${file}:${st.mtimeMs}:${st.size}` : file;
  const cached = metaCache.get(ckey);
  if (cached) return cached;
  const head = readSlice(file, HEAD_BYTES, false).split('\n');
  let cwd = '';
  let title = '';
  let renamed = false; // a Claude Code rename line ({type: 'custom-title'}) ends the head scan early
  let automation = false;
  let sawMeta = false;
  let scanned = 0;
  for (const ln of head) {
    scanned++;
    const o = parse(ln);
    if (!o) continue;
    if (o.type === 'custom-title' && o.customTitle) renamed = true;
    const p: unknown = o.payload || o;
    if (!cwd) cwd = text(prop(p, 'cwd') || o.cwd || prop(o.message, 'cwd'));
    if (harness === 'codex' && !sawMeta && (prop(p, 'originator') || prop(p, 'source') || prop(p, 'parent_thread_id') || prop(p, 'cli_version'))) {
      sawMeta = true;
      automation = isCodexAutomation(p);
    }
    if (!title) {
      const isClaude = harness === 'claude-code';
      const role = prop(p, 'role') || prop(o.message, 'role');
      const content = isClaude ? prop(o.message, 'content') : prop(p, 'content');
      if (role === 'user') {
        const txt = textOf(content, isClaude).trim();
        if (txt && !isBoilerplate(txt)) title = txt.replace(/\s+/g, ' ').slice(0, 140);
      }
    }
    // keep scanning a little past cwd and title to catch the (early, repeated) rename line
    if (cwd && title && (renamed || scanned > 120)) break;
  }
  // Machine-generated sessions, by prompt shape: Codex scheduled runs
  // ("Automation: <name> Automation ID: <id>") and the headless `claude -p`
  // one-shots of an AI-summary feature.
  if (!automation && title && (
    (/^Automation:/i.test(title) && /Automation ID:/i.test(title)) ||
    /^Summarize the recent tail of an autonomous coding-agent session/i.test(title)
  )) automation = true;
  const res: MetaResult = { cwd, title, automation };
  metaCache.set(ckey, res);
  if (metaCache.size > 1500) metaCache.clear();
  return res;
}

export interface SessionRow {
  harness: Harness;
  id: string;
  cwd: string;
  /** The cwd with the home folder shown as `~`. */
  repo: string;
  title: string;
  state: SessionState;
  stateReason: string;
  tier: SessionTier;
  lastActiveMs: number;
  msgCountEst: number;
  ageMs: number;
  path: string;
  contextPct?: number | null;
  costUSD?: number | null;
  apiEquivUSD?: number | null;
  model?: string;
}

export interface ListRecentOpts { maxAgeH?: number; limit?: number; home: string; now?: number }

const TIER_RANK: Record<SessionTier, number> = { hot: 0, drifting: 1, archived: 2 };

function baseScan(home: string, maxAgeH: number, limit: number, now0: number): SessionRow[] {
  const cutoff = now0 - maxAgeH * 3.6e6;
  const minYear = new Date(cutoff).getFullYear();
  const rows: SessionRow[] = [];
  for (const h of harnesses(home)) {
    const files: string[] = [];
    walkJsonl(h.dir, files, minYear);
    for (const file of files) {
      if (file.includes('/subagents/') || file.includes('/workflows/')) continue; // child agents
      let st: fs.Stats;
      try { st = fs.statSync(file); } catch { continue; }
      if (st.mtimeMs < cutoff) continue;
      const { cwd, title, automation } = metaFor(file, h.name, st);
      if (automation) continue; // Codex subagent and exec noise
      const sig = readNeedSignals(file, h.name, st);
      // Claude-side noise filter: headless one-shots (summarizer probes,
      // `claude -p`) are automation, not an interactive session waiting on you.
      if (h.name === 'claude-code' && isClaudeOneShot(sig, st, now0)) continue;
      const need = deriveNeedState(sig, st, now0);
      rows.push({
        harness: h.name,
        id: path.basename(file).replace(/\.jsonl$/, ''),
        cwd,
        repo: cwd ? cwd.replace(home, '~') : '',
        title: title || '',
        state: need.state,
        stateReason: need.reason,
        tier: need.tier,
        lastActiveMs: need.lastActiveMs, // last substantive event, not mtime
        msgCountEst: need.msgCountEst,
        ageMs: st.mtimeMs,
        path: file,
      });
    }
  }
  // The newest `limit` files by mtime, then display order: tier first, then
  // needs-you, then session depth, then recency. Depth and recency weights
  // follow the resume-mining odds ratios (depth 2.23 > age 1.82 > question-tail 1.46).
  rows.sort((a, b) => b.ageMs - a.ageMs);
  const out = rows.slice(0, limit);
  out.sort((a, b) =>
    (TIER_RANK[a.tier] - TIER_RANK[b.tier])
    || ((a.state === 'need' ? 0 : 1) - (b.state === 'need' ? 0 : 1))
    || ((b.msgCountEst || 0) - (a.msgCountEst || 0))
    || (b.lastActiveMs - a.lastActiveMs));
  return out;
}

/** Recent top-level sessions across harnesses (subagent and workflow children left out), with usage and model. */
export function listRecent(opts: ListRecentOpts): SessionRow[] {
  const out = baseScan(opts.home, opts.maxAgeH || 72, opts.limit || 40, opts.now ?? Date.now());
  for (const r of out) {
    const u = readUsage(r.path, r.harness);
    if (u) {
      r.contextPct = u.contextPct;
      r.costUSD = u.costUSD;
      r.apiEquivUSD = u.apiEquivUSD;
    }
    const model = readModel(r.path, r.harness);
    if (model !== null) r.model = model || (u && u.model) || '';
    else if (u) r.model = u.model;
  }
  return out;
}
