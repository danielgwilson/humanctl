// Bounded, read-only file access and the line helpers every part of the
// session reader shares (today's lib/sessions.ts). Huge transcripts are read by
// head or tail slices, never loaded whole. Nothing here writes a file.

import fs from 'node:fs';
import path from 'node:path';

export type Harness = 'codex' | 'claude-code';
export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
/** A property of a JSON value, or undefined when the value is not an object. */
export const prop = (v: unknown, k: string): unknown => (isObj(v) ? v[k] : undefined);
/** A JSON line as an object, or null (a line that is not JSON, or not an object, carries nothing). */
export const parse = (line: string): Obj | null => {
  try { const v: unknown = JSON.parse(line); return isObj(v) ? v : null; } catch { return null; }
};
/** A truthy value as text (as `x || ''` then string concatenation would give), else ''. */
export const text = (v: unknown): string => (v ? String(v) : '');

/** Where each harness keeps its transcripts, under the given home. */
export function harnesses(home: string): { name: Harness; dir: string }[] {
  return [
    { name: 'codex', dir: path.join(home, '.codex', 'sessions') },
    { name: 'claude-code', dir: path.join(home, '.claude', 'projects') },
  ];
}

// Codex stores rollouts under sessions/YYYY/MM/DD. When a minYear is given we
// skip whole year directories older than it: a file modified within the recency
// window cannot live in a year before the cutoff's year (true even across a
// new-year boundary, since minYear is the cutoff's own year). This avoids
// statting thousands of archived transcripts on every scan. Safe for Claude too,
// whose project dirs are never named as bare 4-digit years.
export function walkJsonl(dir: string, out: string[], minYear?: number): void {
  let ents: fs.Dirent[];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (minYear && /^\d{4}$/.test(e.name) && +e.name < minYear) continue; // skip archived years
      walkJsonl(p, out, minYear);
    } else if (e.name.endsWith('.jsonl')) out.push(p);
  }
}

export function readSlice(file: string, bytes: number, fromEnd: boolean): string {
  try {
    const { size } = fs.statSync(file);
    const len = Math.min(bytes, size);
    const start = fromEnd ? size - len : 0;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    fs.closeSync(fd);
    return buf.toString('utf8');
  } catch { return ''; }
}

export function readBytesRaw(file: string, start: number, len: number): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, start);
    return n === len ? buf : buf.subarray(0, n);
  } finally { fs.closeSync(fd); }
}

// "Ask the session" probes prefixed their injected user turn with this
// sentinel, and Codex appended them into the real rollout, so persisted probe
// turns read as non-substantive: never a title, never a state flip. Turns
// already in transcripts still carry it.
export const BTW_RE = /^\[humanctl btw\]/;

// Replies to an ask were injected with a different sentinel on purpose: a reply
// is the human's real answer, so it reads as a REAL user turn everywhere a probe
// must not. It is intentionally absent from isBoilerplate's regex.
export const REPLY_SENTINEL_RE = /^\[humanctl reply\]\s*/;

export function isBoilerplate(t: string | null | undefined): boolean {
  if (!t) return true;
  return /^# AGENTS\.md|^<INSTRUCTIONS|^<skill|^<environment_context|^<subagent|^<turn_aborted|^<channel|^<local-command|^<task-notification|^<command-message|^<command-name|^<system-reminder|^This session is being continued|^Caveat: The messages below|^\[Request interrupted|^\[Request\]|^\[humanctl btw\]/.test(t);
}

export function textOf(content: unknown, claude: boolean): string {
  if (Array.isArray(content)) {
    return content
      .map((x: unknown) => (x && (claude ? prop(x, 'type') === 'text' : true) ? text(prop(x, 'text')) : ''))
      .join(' ');
  }
  return typeof content === 'string' ? content : '';
}

export function arrText(content: unknown): string {
  if (Array.isArray(content)) return content.map((x: unknown) => text(x && (prop(x, 'text') || prop(x, 'thinking')))).join(' ');
  return typeof content === 'string' ? content : '';
}

export function assistantText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((x: unknown) => x && prop(x, 'type') === 'text').map((x: unknown) => text(prop(x, 'text'))).join(' ');
  return '';
}

export function genuineUserText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    if (content.some((x: unknown) => x && prop(x, 'type') === 'tool_result')) return '';
    return content.filter((x: unknown) => x && prop(x, 'type') === 'text').map((x: unknown) => text(prop(x, 'text'))).join(' ');
  }
  return '';
}
