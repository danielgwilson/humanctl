// Submit an answer immediately from either the feed or the open post. Replace Sending with the outcome
// after confirmation. Report errors in a three-second toast. On a 409, reload the post to show the
// answer the server accepted.
//
// Share one AnswerState per post across screens. Ignore repeat sends while a post is sending or settled,
// but allow different posts to send independently. Reuse the request ID on retries until the server
// responds. An edited answer can get the original receipt, so only confirm a matching answer.

import { useSyncExternalStore } from 'react';

import { track } from '../lib/analytics';
import { api, type PostView } from '../lib/api';
import { currentOf, type UpdatePost } from '../lib/current-post';
import { showToast } from '../lib/toast';

export type AnswerState = { kind: 'idle' } | { kind: 'sending'; choice: string | null } | { kind: 'sent' } | { kind: 'conflict' };

const IDLE: AnswerState = { kind: 'idle' };
// A post keeps its key when the agent asks again. The previous answer and its
// retry ID belong to the question that was on screen when the person sent it.
interface Attempt { question: string; request: string; state: AnswerState }
export const questionOf = (p: PostView): string => p.questionVersion ?? p.updatedAt;
const states = new Map<string, Attempt>();
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => listeners.delete(cb); };
const put = (key: string, attempt: Attempt, state: AnswerState): void => {
  attempt.state = state;
  states.set(key, attempt);
  version += 1;
  for (const l of listeners) l();
};

/** The state of one post's answer. */
export const answerState = (key: string): AnswerState => states.get(key)?.state ?? IDLE;
/** For tests. */
export function resetAnswers(): void { states.clear(); version += 1; }

/** The one send: what is allowed from each state. Only idle sends. */
async function send(p: PostView, body: { choiceId?: string; note?: string }, onUpdate: UpdatePost, inDetail: boolean): Promise<boolean> {
  const question = questionOf(p);
  const prior = states.get(p.key);
  if (prior?.question === question && prior.state.kind !== 'idle') return false;
  const current = currentOf(p);
  if (questionOf(current) !== question || current.answer || current.closed || !current.needsYou) return false;
  const retry = prior?.question === question && prior.request;
  const attempt = { question, request: retry || crypto.randomUUID(), state: IDLE };
  put(p.key, attempt, { kind: 'sending', choice: body.choiceId ?? null });
  const r = await api.answer(p, body, attempt.request);
  if (states.get(p.key) !== attempt) return false;
  // The agent may already have opened the next question. Never settle it
  // with an earlier receipt, even if both questions have the same choices.
  const latest = currentOf(p);
  if (questionOf(latest) !== question && !(r.ok && latest.answer && latest.answer.answerId === r.data?.answer?.answerId)) {
    put(p.key, attempt, IDLE);
    showToast('Question changed. Check it again.');
    return false;
  }
  // The receipt can drop after the 200 headers, or a gateway can time out after the answer landed.
  // Keep the key for the next manual attempt.
  const uncertain = r.ok
    ? r.data?.answer?.outcome !== 'held'
    : !r.signedOut && (r.status === 0 || r.status === 408 || r.status >= 500);
  if (uncertain) {
    put(p.key, attempt, IDLE);
    showToast("Couldn't confirm your answer");
    return false;
  }
  if (r.ok) {
    const { answer } = r.data;
    const matches = answer.choiceId === (body.choiceId ?? null) && answer.note === (body.note ?? null);
    put(p.key, attempt, { kind: matches ? 'sent' : 'conflict' });
    // From the post as the page holds it now, so a reply or read mark that landed meanwhile stays.
    const apply = (copy: PostView): PostView => questionOf(copy) === question && !copy.closed && !copy.answer
      ? { ...copy, answer, needsYou: false } : copy;
    onUpdate(apply(latest), apply);
    if (!matches) {
      // Keep the edited words in the open post and cancel the feed's check for the new choice.
      showToast('Only your first answer was saved');
      return false;
    }
    if (retry) showToast('Answer saved');
    track('ask_answered', { with_choice: Boolean(body.choiceId), with_note: Boolean(body.note), in_detail: inDetail });
    return true;
  }
  if (r.status === 409) {
    const changed = r.error.startsWith('Question changed.');
    put(p.key, attempt, changed ? IDLE : { kind: 'conflict' });
    const again = await api.post(p);
    if (states.get(p.key) !== attempt || questionOf(currentOf(p)) !== question) return false;
    if (again.ok && again.data?.key === p.key) {
      const apply = (copy: PostView): PostView => {
        if (questionOf(copy) !== question || copy.answer || copy.closed) return copy;
        // Keep local work done during the refresh, including queued React edits.
        const refreshed = { ...again.data };
        for (const key of ['replies', 'reactions', 'readAt', 'unread', 'archivedAt', 'notInterestedAt', 'pinnedAt', 'savedAt', 'snoozedUntil', 'hidden'] as const) {
          if (copy[key] !== p[key]) Object.assign(refreshed, { [key]: copy[key] });
        }
        return refreshed;
      };
      onUpdate(apply(currentOf(p)), apply);
    }
    if (changed) { showToast(r.error); return false; }
    // Distinguish a confirmed answer from an ask the agent withdrew.
    const answered = Boolean(r.data && typeof r.data === 'object' && 'answer' in r.data && r.data.answer);
    showToast(`Already ${answered ? 'answered' : 'closed'} somewhere else`);
    return false;
  }
  put(p.key, attempt, IDLE);
  showToast(`Not sent: ${r.error}`);
  return false;
}

export interface Answering {
  /** One post's answer state. */
  state: (p: PostView) => AnswerState;
  /** Some post's answer is on its way. */
  busy: boolean;
  choose: (p: PostView, choiceId: string, note?: string) => Promise<boolean>;
  /** An answer with only words: the reply field on an ask. */
  say: (p: PostView, note: string) => Promise<boolean>;
}

/** inDetail marks answers from the open post for the ask_answered event. */
export function useAnswer(onUpdate: UpdatePost, inDetail = false): Answering {
  useSyncExternalStore(subscribe, () => version, () => 0);
  return {
    // A live update can show our answer before the HTTP response clears
    // the submitted draft. Keep Send busy until then. A new ask is free.
    state: (p) => p.answer || p.closed || states.get(p.key)?.question === questionOf(p) ? answerState(p.key) : IDLE,
    busy: [...states.values()].some((s) => s.state.kind === 'sending'),
    choose: (p, choiceId, note) => send(p, { choiceId, ...(note ? { note } : {}) }, onUpdate, inDetail),
    say: (p, note) => send(p, { note }, onUpdate, inDetail),
  };
}
