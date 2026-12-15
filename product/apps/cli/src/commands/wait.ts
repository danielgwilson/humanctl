// humanctl wait --board ID [--card CARD] [--timeout SECONDS]
// humanctl wait --post ID [--workspace NAME] [--timeout SECONDS]
//
// Holds one server-sent-events line open and prints each answer as one JSON
// line the moment it is stored; no polling. With --card it ends at that card's
// vote; without, when every card has one. A dropped line is opened again.
// As today's waits (bin/hub-commands.ts:40-42): --timeout defaults to 540 s,
// under the 600 s an agent shell gives one command; a timeout exits 3, and a
// question its agent withdrew (posts close) exits 4. --post ends through the
// same WaitOutcome, printer and exit codes as `ask get --wait` (wait-answer.ts,
// io.ts); a board wait prints `kind: 'vote'` lines and ends in a timeout outcome.

import { ApiError, CLI_NAME, VoteView, type VoteLine, type WaitOutcome } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, printOutcome, retriable, timeoutSeconds, type Io } from '../io.ts';
import { resolveWorkspace } from '../find-post.ts';
import { safeWorkspace, workspaceFor } from '../origin.ts';
import { startProgress, type Progress } from '../progress.ts';
import { findKind, waitForAnswer } from '../wait-answer.ts';

const RETRY_MS = [500, 1000, 2000, 5000];

export async function waitCommand(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { board: { type: 'string' }, card: { type: 'string' }, post: { type: 'string' }, workspace: { type: 'string' }, timeout: { type: 'string' } });
  if ((f.board === undefined) === (f.post === undefined)) throw new UsageError('give --board (with --card or not) or --post');
  if (f.card !== undefined && f.board === undefined) throw new UsageError('--card goes with --board');
  if (f.workspace !== undefined && f.post === undefined) throw new UsageError('--workspace goes with --post');
  const seconds = timeoutSeconds(f.timeout);
  const { client, cfg } = clientFor(io);

  if (f.board === undefined) {
    const host = await hostOf(client, cfg);
    const post = f.post!;
    const workspace = f.workspace !== undefined ? safeWorkspace(f.workspace) : await resolveWorkspace(io, client, host, post, workspaceFor(io.cwd), ['post', 'ask']);
    const { kind } = await findKind({ client, host, workspace, id: post });
    const what = `post ${post}`;
    let progress: Progress | undefined;
    try {
      const { outcome } = await waitForAnswer({ client, host, workspace, id: post, kind }, seconds, {
        onReady: () => { io.err(`${CLI_NAME}: waiting on ${what}`); progress = startProgress(io, `waiting on ${what} (up to ${seconds}s)`); },
        clear: () => progress?.clear(),
      });
      progress?.stop();
      // The shared outcome names the item askId; wait names it post, as before.
      const named = { ...outcome, post: `post:${host}/${workspace}/${post}` } as WaitOutcome;
      delete named.askId;
      return printOutcome(io, named);
    } finally { progress?.stop(); }
  }

  // A board: each vote is one line; the wait ends at that card's vote, or when every card has one.
  const board = f.board;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), seconds * 1000);
  const seen = new Set<string>();
  let progress: Progress | undefined;
  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        for await (const m of client.voteStream(board, f.card, stop.signal)) {
          attempt = 0;
          if (m.event === 'done') return EXIT.ok;
          if (m.event === 'ready') {
            if (!seen.has('ready')) { seen.add('ready'); const what = `board ${board}${f.card ? ` card ${f.card}` : ''}`; io.err(`${CLI_NAME}: waiting on ${what}`); progress = startProgress(io, `waiting on ${what} (up to ${seconds}s)`); }
            continue;
          }
          const id = m.id ?? m.data;
          if (seen.has(id)) continue;
          seen.add(id);
          progress?.clear();
          const v = VoteView.parse(JSON.parse(m.data));
          const line: VoteLine = { kind: 'vote', board: v.boardId, card: v.cardId, vote: v.v, n: v.n, voter: v.voterId, at: v.at };
          json(io, line);
        }
      } catch (e) {
        if (stop.signal.aborted) break;
        if (e instanceof ApiError) {
          if (e.status === 403 && (e.body as { hidden?: unknown } | null)?.hidden === true) { progress?.stop(); return printOutcome(io, { kind: 'hidden', ok: false, hidden: true, error: e.message }); }
          if (!retriable(e)) throw e;
        }
      }
      if (stop.signal.aborted) break;
      await new Promise((r) => setTimeout(r, RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]));
    }
    progress?.stop();
    return printOutcome(io, { kind: 'timeout', ok: false, timedOut: true, seconds });
  } finally {
    progress?.stop();
    clearTimeout(timer);
  }
}
