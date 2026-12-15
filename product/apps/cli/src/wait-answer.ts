// The wait on one post's or ask's answer, shared by `humanctl wait --post` and `humanctl ask get --wait`. It holds the
// answer stream open, opens it again after a drop or a retriable refusal (a 503 "too many waits"), and ends in one
// WaitOutcome. After the stream says answer or closed it reads the post again: the post decides, so a reopened ask
// keeps waiting and an answered-then-closed ask is answered.

import { ApiError, type AnsweredOutcome, type Client, type PostView, type WaitOutcome } from '@humanctl/api';

import { retriable } from './io.ts';

type Kind = 'post' | 'ask';
const RETRY_MS = [500, 1000, 2000, 5000];

export interface WaitTarget { client: Client; host: string; workspace: string; id: string; kind: Kind }

/** The kind that holds `id`: a post, else an ask imported from today's store. The first ApiError stands when neither does. */
export async function findKind(c: Omit<WaitTarget, 'kind'>): Promise<{ v: PostView; kind: Kind }> {
  let first: unknown;
  for (const kind of ['post', 'ask'] as const) {
    try { return { v: await c.client.getPost(c.host, c.workspace, c.id, kind), kind }; } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
      first ??= e;
    }
  }
  throw first;
}

/** What the post says now. A held answer wins over a close, so `ok` and `status` agree. Null: still waiting. */
export function settled(v: PostView, id: string, waitedSeconds: number): WaitOutcome | null {
  const a = v.answer;
  if (a) {
    const o: AnsweredOutcome = { kind: 'answered', ok: true, status: 'answered', choice: a.choiceId, choiceId: a.choiceId ?? '__note__', note: a.note, voter: a.voterId, at: a.at, askId: id, waitedSeconds };
    return o;
  }
  if (v.closed) return { kind: 'closed', ok: false, closed: v.closed, status: v.closed.status, askId: id, waitedSeconds };
  return null;
}

export interface WaitHooks { onReady?: () => void; clear?: () => void }

const nap = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

/** Waits up to `seconds`. Returns the outcome and, for answered and closed, the post as it was read. */
export async function waitForAnswer(t: WaitTarget, seconds: number, hooks: WaitHooks = {}): Promise<{ outcome: WaitOutcome; post?: PostView }> {
  const started = Date.now();
  const waited = (): number => Math.round((Date.now() - started) / 1000);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), seconds * 1000);
  let attempt = 0;
  let ready = false;
  try {
    while (!stop.signal.aborted) {
      try {
        for await (const m of t.client.answerStream(t.host, t.workspace, t.id, stop.signal, t.kind)) {
          attempt = 0;
          if (m.event === 'ready') { if (!ready) { ready = true; hooks.onReady?.(); } continue; }
          if (m.event !== 'answer' && m.event !== 'closed') continue;
          const v = await t.client.getPost(t.host, t.workspace, t.id, t.kind);
          const outcome = settled(v, t.id, waited());
          if (outcome) { hooks.clear?.(); return { outcome, post: v }; }
          break; // reopened since the stream spoke: open the line again
        }
      } catch (e) {
        if (stop.signal.aborted) break;
        if (e instanceof ApiError) {
          const b = e.body as { hidden?: unknown } | null;
          if (e.status === 403 && b?.hidden === true) return { outcome: { kind: 'hidden', ok: false, hidden: true, error: e.message, askId: t.id, waitedSeconds: waited() } };
          if (!retriable(e)) throw e;
        }
      }
      await nap(RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]!, stop.signal);
      attempt += 1;
    }
  } finally { clearTimeout(timer); }
  return { outcome: { kind: 'timeout', ok: false, timedOut: true, seconds, askId: t.id, waitedSeconds: waited() } };
}
