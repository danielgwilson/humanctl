// The session reader behind `sessions push`, on fixture transcripts in a temp
// HOME: states, tiers, counts, order, title clipping and titles: false. The
// real ~/.claude and ~/.codex are never read.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildDigest } from '../src/sessions/digest.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const now = Date.now();
const iso = (ms: number): string => new Date(ms).toISOString();

function write(file: string, lines: unknown[], mtime: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  fs.utimesSync(file, mtime / 1000, mtime / 1000);
}

const LONG = `Please fix the login bug where the session cookie expires early, ${'and check every redirect on the way back to the feed '.repeat(4)}`.trim();

function fixtureHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-sessions-'));
  const cwd = path.join(home, 'work', 'repo-a');
  const proj = path.join(home, '.claude', 'projects', '-work-repo-a');
  const user = (ts: number, content: unknown) => ({ type: 'user', timestamp: iso(ts), cwd, message: { role: 'user', content } });
  const assistant = (ts: number, content: unknown[], usage?: unknown) => ({ type: 'assistant', timestamp: iso(ts), message: { role: 'assistant', model: 'claude-opus-4-5', content, ...(usage ? { usage } : {}) } });

  // A: Claude Code, ends on a question two hours ago.
  const a = now - 2 * HOUR;
  write(path.join(proj, 'aaaa1111.jsonl'), [
    user(a - 10 * MIN, LONG),
    assistant(a - 9 * MIN, [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: {} }]),
    user(a - 8 * MIN, [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
    assistant(a, [{ type: 'text', text: 'Fixed the login bug. Should I merge the PR?' }], { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 1000 }),
  ], a);
  // A subagent of A: a child agent, left out.
  write(path.join(proj, 'aaaa1111', 'subagents', 'agent-1.jsonl'), [user(a, 'child'), assistant(a, [{ type: 'text', text: 'Should I?' }])], a);

  // B: Claude Code, a tool call in flight a minute ago.
  const b = now - MIN;
  write(path.join(proj, 'bbbb2222.jsonl'), [
    user(b - MIN, 'Run the deploy'),
    assistant(b, [{ type: 'tool_use', id: 't2', name: 'Bash', input: {} }]),
  ], b);

  // F: Claude Code, ended without an ask 30 hours ago (drifting).
  const f = now - 30 * HOUR;
  write(path.join(proj, 'ffff6666.jsonl'), [
    user(f - 5 * MIN, 'Summarize the logs'),
    assistant(f - 4 * MIN, [{ type: 'tool_use', id: 't3', name: 'Read', input: {} }]),
    user(f - 3 * MIN, [{ type: 'tool_result', tool_use_id: 't3', content: 'log' }]),
    assistant(f, [{ type: 'text', text: 'Here is the summary of the logs.' }]),
  ], f);

  // E: older than the 72 hour window, left out.
  const e = now - 100 * HOUR;
  write(path.join(proj, 'eeee5555.jsonl'), [
    user(e - MIN, 'Old work'),
    assistant(e - MIN, [{ type: 'tool_use', id: 't4', name: 'Bash', input: {} }]),
    user(e - MIN, [{ type: 'tool_result', tool_use_id: 't4', content: 'ok' }]),
    assistant(e, [{ type: 'text', text: 'Should I keep going?' }]),
  ], e);
  // G: a headless one-shot (one prompt, one answer, no tools) two hours ago, left out.
  write(path.join(proj, 'gggg7777.jsonl'), [user(a, 'Summarize this'), assistant(a, [{ type: 'text', text: 'A summary.' }])], a);

  // C: a Codex rollout that reports a merge three hours ago.
  const c = now - 3 * HOUR;
  const day = path.join(home, '.codex', 'sessions', String(new Date(now).getFullYear()), '12', '02');
  const ev = (ts: number, type: string, payload: unknown) => ({ timestamp: iso(ts), type, payload });
  write(path.join(day, 'rollout-2026-12-02T10-00-00-cccc3333.jsonl'), [
    ev(c - 5 * MIN, 'session_meta', { id: 'cccc3333', cwd: path.join(home, 'work', 'repo-c'), originator: 'codex_cli_rs', cli_version: '0.60.0' }),
    ev(c - 5 * MIN, 'turn_context', { model: 'gpt-5.4', cwd: path.join(home, 'work', 'repo-c') }),
    ev(c - 4 * MIN, 'event_msg', { type: 'user_message', message: 'Ship the release notes' }),
    ev(c - 4 * MIN, 'response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Ship the release notes' }] }),
    ev(c - 2 * MIN, 'response_item', { type: 'function_call', name: 'shell', arguments: '{}' }),
    ev(c, 'event_msg', { type: 'agent_message', message: 'Deployed and merged the release notes.' }),
    ev(c, 'event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: 10000, cached_input_tokens: 4000, output_tokens: 1000, total_tokens: 11000 }, last_token_usage: { input_tokens: 8000 }, model_context_window: 200000 } }),
  ], c);
  // D: a Codex subagent thread, left out.
  write(path.join(day, 'rollout-2026-12-02T10-05-00-dddd4444.jsonl'), [
    ev(c, 'session_meta', { id: 'dddd4444', cwd: home, originator: 'codex_cli_rs', parent_thread_id: 'cccc3333' }),
    ev(c, 'event_msg', { type: 'user_message', message: 'Check the tests' }),
    ev(c, 'event_msg', { type: 'agent_message', message: 'Should I run them all?' }),
  ], c);
  return home;
}

describe('session digest', () => {
  const home = fixtureHome();

  it('reads states, tiers and counts, leaves out children, automation, one-shots and old files, and orders as today', () => {
    const d = buildDigest({ titles: true, home, now });
    expect(d.sessions.map((s) => s.id)).toEqual(['aaaa1111', 'rollout-2026-12-02T10-00-00-cccc3333', 'bbbb2222', 'ffff6666']);
    expect(d.sessions.map((s) => [s.harness, s.state, s.tier, s.stateReason])).toEqual([
      ['claude-code', 'need', 'hot', 'asks which way to go'],
      ['codex', 'done', 'hot', 'reports completion, no ask'],
      ['claude-code', 'work', 'hot', 'tools in flight'],
      ['claude-code', 'idle', 'drifting', 'ended without an ask'],
    ]);
    expect(d).toMatchObject({ needsYou: 1, working: 1, titles: true, generatedAt: new Date(now).toISOString() });
  });

  it('omits the repo and sends usage, spend and the model', () => {
    const [a, c] = buildDigest({ titles: true, home, now }).sessions;
    expect(a).toMatchObject({ repo: '', contextPct: 4, model: 'claude-opus-4-5', lastActiveMs: now - 2 * HOUR });
    expect(a!.costUSD).toBeCloseTo((1000 * 5 + 200 * 25 + 5000 * 0.5 + 1000 * 6.25) / 1e6, 9);
    expect(c).toMatchObject({ repo: '', contextPct: 4, model: 'gpt-5.4', title: 'Ship the release notes' });
    expect(c!.costUSD).toBeCloseTo((6000 * 1.25 + 4000 * 0.125 + 1000 * 10) / 1e6, 9);
    expect(Object.keys(a!).sort()).toEqual(['contextPct', 'costUSD', 'harness', 'id', 'lastActiveMs', 'model', 'repo', 'state', 'stateReason', 'tier', 'title']);
  });

  it('cuts a title to 120 characters and sends none with titles: false', () => {
    const [a] = buildDigest({ titles: true, home, now }).sessions;
    expect(a!.title).toBe(LONG.replace(/\s+/g, ' ').slice(0, 120));
    const off = buildDigest({ titles: false, home, now });
    expect(off.titles).toBe(false);
    expect(off.sessions.every((s) => s.title === '' && s.stateReason === '')).toBe(true);
    expect(off.sessions.map((s) => s.state)).toEqual(['need', 'done', 'work', 'idle']);
  });

  it('keeps the newest files by mtime under --limit, then orders them', () => {
    expect(buildDigest({ titles: true, home, now, limit: 2 }).sessions.map((s) => s.id)).toEqual(['aaaa1111', 'bbbb2222']);
    expect(buildDigest({ titles: true, home, now, maxAgeH: 200 }).sessions.map((s) => s.id)).toContain('eeee5555');
  });

  it('finds nothing in an empty home', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-sessions-empty-'));
    expect(buildDigest({ titles: true, home: empty, now })).toMatchObject({ needsYou: 0, working: 0, sessions: [] });
  });
});
