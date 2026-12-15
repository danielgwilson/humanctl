// Who the ball is with, read from a transcript's tail (today's lib/sessions.ts,
// "Needs-you v3"). A 2026-07 audit of 60 real sessions graded a last-role rule
// at 36% precision; the failure modes it found are handled here:
//   - trailing local commands (/model, /effort) and metadata appends (pr-link,
//     mode, custom-title lines) flip the last role or refresh mtime without
//     being conversation: states use SUBSTANTIVE events only, and a session is
//     aged by the last substantive event's own timestamp, not file mtime;
//   - progress-shaped assistant tails ("running the deploy now") are the agent
//     working: they need you only when the final assistant message is question-
//     or decision-shaped;
//   - a user interrupt with no assistant turn after it means only you can act;
//   - headless one-shot sessions (summarizer probes, `claude -p`) are
//     automation and leave the list.
// Every rule is a deterministic shape rule over bounded tail slices, with no
// model calls; every state carries its reason.

import type fs from 'node:fs';

import { arrText, assistantText, BTW_RE, genuineUserText, isBoilerplate, parse, prop, readSlice, REPLY_SENTINEL_RE, text, type Harness } from './read.ts';

export type SessionState = 'need' | 'work' | 'done' | 'idle' | 'block';
export type SessionTier = 'hot' | 'drifting' | 'archived';

// Attention tiers (the time axis), measured from the last SUBSTANTIVE event's
// own timestamp, never file mtime (metadata appends refresh mtime on dead
// threads). Windows from resume-pattern mining over the full local session
// history (2026-07): a session idle a full day still has roughly a 1-in-3
// chance of ever being picked up, but near-term actionability collapses past
// 24h, and past 7 days only ~6% ever return.
//   hot      < 24h
//   drifting 24h-7d
//   archived > 7d
export const TIER_HOT_MS = 24 * 60 * 60 * 1000;
export const TIER_DRIFT_MS = 7 * 24 * 60 * 60 * 1000;
// "working" freshness window: how recently a session must have moved for a
// user-last turn or a progress-shaped tail to count as actively worked.
export const FRESH_MS = 30 * 60 * 1000;

// Strong ask patterns: decision- or handoff-shaped phrases scanned over the
// whole final assistant message. Sourced from the audit's true needs-you tails.
const ASK_STRONG: [RegExp, string][] = [
  [/\bsay the word\b/i, 'awaiting your go-ahead'],
  [/\bsay ["'`]/i, 'awaiting your go-ahead'],
  [/\byour call\b/i, 'awaiting your decision'],
  [/\bonly you can\b/i, 'an action only you can take'],
  [/\bawaiting your\b/i, 'awaiting your decision'],
  [/\byour (click|move|decision|approval|sign.?off)\b/i, 'awaiting your decision'],
  [/\bstill yours\b/i, 'items still on your desk'],
  [/\btell me (to|which|whether|if|when|how)\b/i, 'asks you a question'],
  [/\bwant you to (confirm|decide|pick|choose|review|approve|weigh)\b/i, 'asks you to confirm'],
  [/\bwaiting (on|for) (you\b|your|a? ?human)/i, 'waiting on you'],
  [/\bhuman (approval|review|sign.?off)\b/i, 'waiting on your review'],
  [/\breview[_\s-]?required\b/i, 'waiting on your review'],
  [/\bblocked on (you\b|your)/i, 'blocked on you'],
  [/\bneeds? your (review|approval|input|call|decision|sign.?off|go\b)/i, 'needs your input'],
  [/\bready for your (review|merge|approval|sign.?off)\b/i, 'ready for your review'],
];
// Soft ask patterns: offer-shaped phrases that only count near the very end of
// the message (mid-message offers are usually already resolved by the tail).
const ASK_SOFT: [RegExp, string][] = [
  [/\bwant me to\b/i, 'offers you a next step'],
  [/\bshould i\b/i, 'asks which way to go'],
  [/\bshall i\b/i, 'asks which way to go'],
  [/\bdo you want\b/i, 'asks what you want'],
  [/\bwould you (like|prefer|rather)\b/i, 'asks what you want'],
  [/\bif you (want|like|prefer)\b/i, 'offers you a next step'],
  [/\bif you'd like\b/i, 'offers you a next step'],
  [/\blet me know (which|whether|if|what|how|when)\b/i, 'asks you a question'],
  [/(^|\n)\s*(?:\d+[.)]|[-*])\s*confirm\b/i, 'asks you to confirm'],
];
const ASK_SOFT_WINDOW = 1200; // chars from the end of the final assistant message
const ASK_QUESTION_WINDOW = 300;
// A stale user-last thread was cut off before the agent answered: only you can
// revive it. Flag it only when your parting message asked for motion (a
// question or a directive), not a closing acknowledgment.
const REPLY_ASK_RE = /\?|\b(please|yes|let'?s|go ahead|continue|proceed|do it|can you|could you|next|try|fix|make|add|update|run)\b/i;
// Future-tense guard: "I'll report when it's ready for your merge" is progress,
// not an ask. Reject a match whose containing sentence sets it in the future.
const FUTURE_GUARD_RE = /\b(i'?ll|i will|when (it|this|that)|once (it|this|that)|until|going to)\b/i;
// Completion-shaped closure verbs near the end of the final assistant message.
const DONE_RE = /\b(merged|shipped|deployed|released|published|landed|killed|completed?|finished|done and (pushed|merged)|all (checks )?green)\b/i;
const DONE_WINDOW = 300;

function sentenceAround(t: string, index: number): string {
  const start = Math.max(t.lastIndexOf('.', index), t.lastIndexOf('!', index), t.lastIndexOf('?', index), t.lastIndexOf('\n', index)) + 1;
  return t.slice(start, index);
}
function matchAsk(list: [RegExp, string][], t: string): string | null {
  for (const [re, reason] of list) {
    const m = re.exec(t);
    if (!m) continue;
    if (FUTURE_GUARD_RE.test(sentenceAround(t, m.index))) continue;
    return reason;
  }
  return null;
}

// Classify the final assistant message: ask-shaped (returns the reason), or
// null. Question rule: the message, or its last non-empty line within the final
// ~300 chars, ends with a question mark aimed at the reader.
export function askShapeOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = String(raw).trim();
  const strong = matchAsk(ASK_STRONG, t);
  if (strong) return strong;
  const soft = matchAsk(ASK_SOFT, t.slice(-ASK_SOFT_WINDOW));
  if (soft) return soft;
  const tail = t.slice(-ASK_QUESTION_WINDOW).replace(/[\s"'`)\]*_]+$/, '');
  if (tail.endsWith('?')) return 'asks you a question';
  const lines = t.slice(-ASK_QUESTION_WINDOW).split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1];
  if (last !== undefined && /\?$/.test(last.replace(/[\s"'`)\]*_]+$/, ''))) return 'asks you a question';
  return null;
}
export function doneShapeOf(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return DONE_RE.test(String(raw).trim().slice(-DONE_WINDOW));
}

// The tail of a transcript as normalized substantive events, and the signals
// derived from them. Metadata lines (pr-link, mode, custom-title, last-prompt,
// permission-mode, queue-operation, attachments) and local commands (/model,
// /effort) are left out of both the events and the last-activity time: an
// appended footer must never make a dead thread look alive, and a trailing
// /model must never mask a pending assistant ask.
const NEED_TAIL_BYTES: Record<Harness, number> = { 'claude-code': 512 * 1024, codex: 3 * 1024 * 1024 };

export interface NeedSignals {
  lastKind: 'user' | 'assistant' | 'interrupt' | 'unknown';
  interrupted: boolean;
  inFlight: boolean;
  lastAssistantText: string;
  lastUserText: string;
  lastActiveMs: number | null;
  userCount: number;
  assistantCount: number;
  toolCount: number;
  wholeFile: boolean;
  msgCountEst: number;
}

// Memoized by (path, mtime, size): the signals change only when the file does.
const needCache = new Map<string, NeedSignals>();
const INTERRUPT_RE = /^\[Request interrupted by user/;

type TlEvent = { kind: 'user' | 'assistant' | 'tool' | 'interrupt'; text?: string; ts: number | null };

const CODEX_TOOL_TYPES = new Set(['function_call', 'local_shell_call', 'custom_tool_call', 'function_call_output', 'local_shell_call_output', 'custom_tool_call_output', 'reasoning']);

export function readNeedSignals(file: string, harness: Harness | string, st: fs.Stats | null): NeedSignals {
  const ckey = st ? `${file}:${st.mtimeMs}:${st.size}` : file;
  const cached = needCache.get(ckey);
  if (cached) return cached;
  const claude = harness === 'claude-code' || file.includes('/.claude/');
  const sliceBytes = NEED_TAIL_BYTES[claude ? 'claude-code' : 'codex'];
  const wholeFile = !st || st.size <= sliceBytes;
  const lines = readSlice(file, sliceBytes, true).split('\n');
  if (!wholeFile && lines.length) lines.shift(); // drop the possibly-partial first tail line
  const events: TlEvent[] = [];
  // Probe pair-drop: a persisted "ask the session" turn is a sentinel-prefixed
  // user message plus the answer the model gave it (and any tool noise between).
  // Dropping only the user line is not enough: the probe's ANSWER would still
  // flip lastKind, refresh lastActiveMs, and get classified by askShapeOf. So a
  // sentinel user event opens a skip window over assistant and tool events until
  // the next genuine user event (or an interrupt, which is always the human).
  let probeSkip = false;
  for (const ln of lines) {
    if (!ln) continue;
    const o = parse(ln);
    if (!o) continue;
    const ts = o.timestamp ? Date.parse(String(o.timestamp)) : NaN;
    const tsv = Number.isFinite(ts) ? ts : null;
    if (claude) {
      const m = o.message;
      const role = prop(m, 'role');
      if (!m || !role) continue;
      const content = prop(m, 'content');
      if (role === 'user') {
        if (Array.isArray(content) && content.some((x: unknown) => x && prop(x, 'type') === 'tool_result')) { if (!probeSkip) events.push({ kind: 'tool', ts: tsv }); continue; }
        const t = genuineUserText(content).trim();
        if (!t) continue;
        if (INTERRUPT_RE.test(t)) { probeSkip = false; events.push({ kind: 'interrupt', ts: tsv }); continue; }
        if (BTW_RE.test(t)) { probeSkip = true; continue; } // probe question: drop it and its answer
        // A human reply to an ask: a REAL user turn, never a probe. It closes an
        // open probe window and counts like any typed message, with the delivery
        // sentinel stripped from the stored text.
        if (REPLY_SENTINEL_RE.test(t)) { probeSkip = false; events.push({ kind: 'user', text: t.replace(REPLY_SENTINEL_RE, ''), ts: tsv }); continue; }
        if (isBoilerplate(t)) continue; // local commands, wrappers, harness meta
        probeSkip = false;
        events.push({ kind: 'user', text: t, ts: tsv });
      } else if (role === 'assistant') {
        if (probeSkip) continue;
        const t = assistantText(content).trim();
        if (t) events.push({ kind: 'assistant', text: t, ts: tsv });
        if (Array.isArray(content) && content.some((x: unknown) => x && prop(x, 'type') === 'tool_use')) events.push({ kind: 'tool', ts: tsv });
      }
    } else {
      const p: unknown = o.payload || o;
      const pt = prop(p, 'type') || o.type;
      const msg = prop(p, 'message');
      if (pt === 'user_message' && msg) {
        const t = String(msg).trim();
        if (/<turn_aborted/.test(t)) { probeSkip = false; events.push({ kind: 'interrupt', ts: tsv }); continue; }
        if (!t) continue;
        if (BTW_RE.test(t)) { probeSkip = true; continue; } // probe question: drop it and its answer
        // As in the Claude branch: a reply is a real user turn, sentinel stripped.
        if (REPLY_SENTINEL_RE.test(t)) { probeSkip = false; events.push({ kind: 'user', text: t.replace(REPLY_SENTINEL_RE, ''), ts: tsv }); continue; }
        if (isBoilerplate(t)) continue; // wrapper boilerplate never closes a probe window
        probeSkip = false;
        events.push({ kind: 'user', text: t, ts: tsv });
      } else if (pt === 'agent_message' && msg) {
        if (probeSkip) continue;
        events.push({ kind: 'assistant', text: String(msg).trim(), ts: tsv });
      } else if (pt === 'turn_aborted') {
        probeSkip = false;
        events.push({ kind: 'interrupt', ts: tsv });
      } else if (typeof pt === 'string' && CODEX_TOOL_TYPES.has(pt)) {
        if (probeSkip) continue;
        events.push({ kind: 'tool', ts: tsv });
      } else if (pt === 'message' && prop(p, 'role') === 'user') {
        const t = arrText(prop(p, 'content')).trim();
        if (!t) continue;
        if (BTW_RE.test(t)) { probeSkip = true; continue; } // the user_message twin of the probe
        // The user_message twin of the reply handling above.
        if (REPLY_SENTINEL_RE.test(t)) { probeSkip = false; events.push({ kind: 'user', text: t.replace(REPLY_SENTINEL_RE, ''), ts: tsv }); continue; }
        if (isBoilerplate(t)) continue;
        if (/<turn_aborted/.test(t)) { probeSkip = false; events.push({ kind: 'interrupt', ts: tsv }); continue; }
        probeSkip = false;
        events.push({ kind: 'user', text: t, ts: tsv });
      } else if (pt === 'message' && prop(p, 'role') === 'assistant') {
        if (probeSkip) continue;
        const t = arrText(prop(p, 'content')).trim();
        if (t) events.push({ kind: 'assistant', text: t, ts: tsv });
      }
    }
  }
  let lastAssistantText = '';
  let lastUserText = '';
  let userCount = 0, assistantCount = 0, toolCount = 0;
  let lastActiveMs: number | null = null;
  for (const e of events) {
    if (e.kind === 'assistant' && e.text) { lastAssistantText = e.text; assistantCount++; }
    else if (e.kind === 'user') { if (e.text) lastUserText = e.text; userCount++; }
    else if (e.kind === 'tool') toolCount++;
    if (e.ts != null) lastActiveMs = e.ts; // events are in file order; keep the last stamped one
  }
  // Walk back past tool noise to the last conversational event.
  let lastKind: NeedSignals['lastKind'] = 'unknown';
  for (let i = events.length - 1; i >= 0; i--) {
    const k = events[i]!.kind;
    if (k === 'tool') continue;
    lastKind = k;
    break;
  }
  const res: NeedSignals = {
    lastKind,
    interrupted: lastKind === 'interrupt',
    inFlight: events.length > 0 && events[events.length - 1]!.kind === 'tool',
    // keep the END of the message: the ask, if any, lives in the tail
    lastAssistantText: text(lastAssistantText).slice(-4000),
    lastUserText: text(lastUserText).slice(-500),
    lastActiveMs,
    userCount,
    assistantCount,
    toolCount,
    wholeFile,
    // depth estimate: substantive messages seen in the slice, scaled up when the
    // slice did not cover the whole file. A sort signal only.
    msgCountEst: wholeFile || !st ? userCount + assistantCount
      : Math.round((userCount + assistantCount) * (st.size / sliceBytes)),
  };
  needCache.set(ckey, res);
  if (needCache.size > 1500) needCache.clear();
  return res;
}

export interface NeedDerivation {
  state: SessionState;
  reason: string;
  tier: SessionTier;
  lastActiveMs: number;
  msgCountEst: number;
}

// The state axis: the session-content verdict alone.
export function deriveNeedState(sig: NeedSignals, st: fs.Stats | null | undefined, now: number): NeedDerivation {
  const lastActiveMs = sig.lastActiveMs || (st ? st.mtimeMs : now);
  const idleMs = now - lastActiveMs;
  const tier: SessionTier = idleMs <= TIER_HOT_MS ? 'hot' : idleMs <= TIER_DRIFT_MS ? 'drifting' : 'archived';
  const ask = askShapeOf(sig.lastAssistantText);
  let state: SessionState = 'idle';
  let reason = 'no waiting signal';
  if (sig.interrupted) {
    state = 'need';
    reason = ask ? 'asked, then you interrupted' : 'you interrupted; only you can resume';
  } else if (sig.inFlight && st && now - st.mtimeMs <= FRESH_MS) {
    state = 'work';
    reason = 'tools in flight';
  } else if (sig.lastKind === 'assistant') {
    if (ask) { state = 'need'; reason = ask; }
    else if (doneShapeOf(sig.lastAssistantText)) { state = 'done'; reason = 'reports completion, no ask'; }
    else if (idleMs <= FRESH_MS) { state = 'work'; reason = 'progress report, still fresh'; }
    else { reason = 'ended without an ask'; }
  } else if (sig.lastKind === 'user') {
    if (idleMs <= FRESH_MS) { state = 'work'; reason = 'your turn was picked up'; }
    else if (REPLY_ASK_RE.test(sig.lastUserText || '')) { state = 'need'; reason = 'your reply was never picked up'; }
    else reason = 'waiting on the agent';
  }
  return { state, reason, tier, lastActiveMs, msgCountEst: sig.msgCountEst };
}

// Headless one-shot detection (Claude side; Codex automation is caught in
// scan.ts). A one-shot is a tiny fully-visible transcript with at most one
// genuine user message, no follow-up, and no tool activity: the shape of
// `claude -p` probes. The freshness guard keeps a new interactive session
// visible while it is still plausibly live.
export function isClaudeOneShot(sig: NeedSignals, st: fs.Stats | null | undefined, now: number): boolean {
  if (!sig.wholeFile) return false;
  if (st && now - st.mtimeMs <= FRESH_MS) return false;
  return sig.userCount <= 1 && sig.assistantCount <= 2 && sig.toolCount === 0 && !sig.interrupted;
}

// The two counts a digest carries. A session "needs you" when its tail asks
// for input and it is still in a live tier; archived sessions are out of both.
export function isNeedsYou(row: { state: string; tier?: string }): boolean {
  return row.state === 'need' && row.tier !== 'archived';
}
export function isWorking(row: { state: string; tier?: string }): boolean {
  return row.state === 'work' && row.tier !== 'archived';
}
