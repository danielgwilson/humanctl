// Where a post comes from

//
// - workspace: the current folder's name plus a 6-hex hash of its full path, so two checkouts named `main` on
//   one machine are two workspaces and the same --id in two repos is two posts;
// - repo: the origin remote's repository name, else the folder that holds the shared .git (a worktree's main
//   checkout), else the folder itself; file reads only, no git process;
// - project: --project or HUMANCTL_PROJECT, the sender's to name;
// - harness: HUMANCTL_HARNESS, else claude-code or codex from their environment, else unknown;
// - session: --session or HUMANCTL_SESSION, as today (no harness session id);
// - agent: --agent or HUMANCTL_AGENT.
// The server pins the host to the token's host whatever is sent.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { OriginIn } from '@humanctl/api';

export const safeWorkspace = (raw: string): string => raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+|[._-]+$/g, '').slice(0, 80) || 'default';

/** Today's workspaceTag: the folder's name and a short hash of its full path. */
export function workspaceFor(cwd: string = process.cwd()): string {
  const resolved = path.resolve(cwd);
  const hash = crypto.createHash('sha1').update(resolved).digest('hex').slice(0, 6);
  return safeWorkspace(`${path.basename(resolved) || 'root'}-${hash}`);
}

/** Today's repoName: the origin remote's repository name, the folder that holds the shared .git, or the folder. */
export function repoName(cwd: string): string {
  const fallback = path.basename(cwd) || 'unknown';
  try {
    let dir = path.resolve(cwd);
    for (let i = 0; i < 40; i++) {
      const dot = path.join(dir, '.git');
      let st: fs.Stats | null = null;
      try { st = fs.statSync(dot); } catch { /* keep walking up */ }
      // An empty or stray .git folder is not a repository; a real one has HEAD.
      if (st && st.isDirectory() && !fs.existsSync(path.join(dot, 'HEAD'))) st = null;
      if (st) {
        let gitDir = dot;
        if (st.isFile()) {
          const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dot, 'utf8'));
          if (!m) return fallback;
          gitDir = path.resolve(dir, m[1]!.trim());
          // A worktree's git dir is <common>/worktrees/<name>; commondir points back at <common>.
          try { gitDir = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()); } catch { /* a submodule: its own git dir */ }
        }
        try {
          const cfg = fs.readFileSync(path.join(gitDir, 'config'), 'utf8');
          const url = /\[remote "origin"\][^[]*?\n\s*url\s*=\s*(\S+)/.exec(cfg);
          const name = url ? /([^/:]+?)(?:\.git)?\/?$/.exec(url[1]!) : null;
          if (name && /^[A-Za-z0-9._-]{1,100}$/.test(name[1]!)) return name[1]!;
        } catch { /* no config: fall through to the folder */ }
        return path.basename(st.isFile() ? path.dirname(gitDir) : dir) || fallback;
      }
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } catch { /* unreadable: the folder name */ }
  return fallback;
}

/** Today's inferHarness. Explicit wins; the raw value is what the page maps to a name. */
export function inferHarness(env: NodeJS.ProcessEnv = process.env): string {
  if (env.HUMANCTL_HARNESS) return env.HUMANCTL_HARNESS.trim().toLowerCase().slice(0, 32) || 'unknown';
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) return 'claude-code';
  if (env.CODEX_SANDBOX || env.CODEX_THREAD_ID || env.CODEX_HOME) return 'codex';
  return 'unknown';
}

/**
 * The agent harness's own session id: Claude Code's CLAUDE_CODE_SESSION_ID or Codex's CODEX_THREAD_ID. A board put sends
 * it as origin.session so Taste can group boards by session. A post sends it as origin.harnessSession, a
 * separate field: origin.session settles the session's waiting posts on --status done, and today's took only
 * --session and HUMANCTL_SESSION.
 */
export function harnessSession(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const s = (env.CLAUDE_CODE_SESSION_ID || env.CODEX_THREAD_ID || '').trim();
  return s ? s.slice(0, 128) : undefined;
}

export interface OriginFlags { project?: string | undefined; session?: string | undefined; agent?: string | undefined; repo?: string | undefined; withHarnessSession?: boolean }

export function originFor(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd(), f: OriginFlags = {}): OriginIn {
  // --repo names the repo as today's detectOrigin override does (lib/hub.ts).
  const o: OriginIn = { repo: (f.repo?.trim() || repoName(cwd)).slice(0, 128), harness: inferHarness(env) };
  const agent = f.agent ?? env.HUMANCTL_AGENT;
  if (agent) o.agent = agent.slice(0, 64);
  // Today reads only --session and HUMANCTL_SESSION (lib/hub.ts:168): a harness's own session id would make every
  // --status done settle that whole session's waiting posts.
  const session = f.session ?? env.HUMANCTL_SESSION;
  if (session) o.session = session.slice(0, 128);
  // The harness id rides in its own field, so it names the poster without changing what --status done settles.
  const hs = f.withHarnessSession ? harnessSession(env) : undefined;
  if (hs) o.harnessSession = hs;
  const project = (f.project ?? env.HUMANCTL_PROJECT ?? '').replace(/\s+/g, ' ').trim();
  if (project) o.project = project.slice(0, 64);
  return o;
}
