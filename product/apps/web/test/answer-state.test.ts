// Deduplicate sends per post and allow different posts to send independently. Hold the mock response
// from api.answer to verify that the page applies it to the latest post state.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { track } from '../src/lib/analytics';
import { api, type PostView } from '../src/lib/api';
import { showToast } from '../src/lib/toast';

const gates = new Map<string, (r: unknown) => void>();
const answer = vi.fn<(p: PostView, body: unknown, key?: string) => Promise<unknown>>((p) => new Promise((res) => { gates.set(p.key, res); }));
vi.mock('../src/lib/api', () => ({ api: { answer: (p: PostView, b?: unknown, k?: string) => answer(p, b, k), post: vi.fn(async () => ({ ok: false })) } }));
vi.mock('../src/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('../src/lib/toast', () => ({ showToast: vi.fn() }));
// The hook is plain state plus useSyncExternalStore; the sends are what is under test.
vi.mock('react', () => ({ useSyncExternalStore: vi.fn() }));

const post = (id: string, over: Partial<PostView> = {}): PostView => ({
  key: `ask:h/w/${id}`, kind: 'ask', host: 'h', workspace: 'w', id, title: 't', summary: null, body: null, agent: null, blocks: [],
  status: null, needsYou: true, seenAt: null, createdAt: 'T0', updatedAt: 'T0', answer: null, closed: null,
  origin: { harness: null, project: null, session: null }, replies: [], pinnedAt: null, savedAt: null, machine: null, media: [],
  ...over,
});
const held = { answerId: 'a1', voterId: 'v', choiceId: 'yes', note: null, via: 'page' as const, at: 'T1', outcome: 'held' };
const ok = { ok: true, status: 200, data: { ok: true, answer: held } };
const lost = { ok: false, status: 0, error: 'network', signedOut: false };

describe('answer state per post', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    gates.clear();
    (await import('../src/lib/current-post')).setCurrent(null);
    (await import('../src/screens/use-answer')).resetAnswers();
  });

  it('sends once for a key pressed twice, and for a key and a click', async () => {
    const { useAnswer, answerState } = await import('../src/screens/use-answer');
    const a = useAnswer(() => undefined, true);
    const b = useAnswer(() => undefined);
    const p = post('1');
    const first = a.choose(p, 'yes');
    const second = a.choose(p, 'yes');
    const third = b.choose(p, 'no');
    expect(answerState(p.key)).toEqual({ kind: 'sending', choice: 'yes' });
    expect(await second).toBe(false);
    expect(await third).toBe(false);
    gates.get(p.key)!(ok);
    expect(await first).toBe(true);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(answerState(p.key)).toEqual({ kind: 'sent' });
    // Settled: a later tap does nothing either.
    expect(await a.choose(p, 'yes')).toBe(false);
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it.each(['sent', 'conflict', 'lost'])('accepts a fresh answer to a reopened question after %s', async (result) => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    const p = post('again');
    const first = useAnswer(putCurrent).choose(p, 'yes');
    gates.get(p.key)!(result === 'sent' ? ok : result === 'lost' ? lost : { ok: false, status: 409, error: 'answered' });
    expect(await first).toBe(result === 'sent');
    const reopened = { ...p, updatedAt: 'T2' };
    putCurrent(reopened);
    const area = useAnswer(putCurrent, true);
    const next = area.say(reopened, 'After lunch');
    expect(answer).toHaveBeenCalledTimes(2);
    expect(answer.mock.calls[1]![2]).not.toBe(answer.mock.calls[0]![2]);
    expect(await useAnswer(putCurrent).choose(reopened, 'yes')).toBe(false);
    gates.get(p.key)!({ ...ok, data: { ok: true, answer: { ...held, answerId: 'a2', choiceId: null, note: 'After lunch' } } });
    expect(await next).toBe(true);
    expect(await area.choose(reopened, 'yes')).toBe(false);
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it('does not attach an old receipt to an identical question asked again while sending', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    const update = vi.fn();
    const p = post('delayed');
    const pending = useAnswer(update, true).choose(p, 'yes');
    const reopened = { ...p, updatedAt: 'T3' };
    putCurrent(reopened);
    gates.get(p.key)!(ok);
    expect(await pending).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
    expect(await useAnswer(update).choose(p, 'yes')).toBe(false);
    const next = useAnswer(update).choose(reopened, 'yes');
    expect(answer).toHaveBeenCalledTimes(2);
    gates.get(p.key)!(ok);
    expect(await next).toBe(true);
  });

  it('ignores an old conflict refresh that arrives after a new answer', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    const p = post('refresh');
    const update = vi.fn();
    type Refresh = Awaited<ReturnType<typeof api.post>>;
    let finish!: (result: Refresh) => void;
    vi.mocked(api.post).mockReturnValueOnce(new Promise<Refresh>((resolve) => { finish = resolve; }));
    const before = useAnswer(update).choose(p, 'no');
    gates.get(p.key)!({ ok: false, status: 409, error: 'answered', data: { answer: held } });
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    const reopened = { ...p, updatedAt: 'T2' };
    putCurrent(reopened);
    const next = useAnswer(update).choose(reopened, 'yes');
    expect(answer).toHaveBeenCalledTimes(2);
    gates.get(p.key)!(ok);
    expect(await next).toBe(true);
    finish({ ok: true, status: 200, data: { ...p, answer: held, needsYou: false } });
    expect(await before).toBe(false);
    expect(update).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledWith({ ...reopened, answer: held, needsYou: false }, expect.any(Function));
  });

  it('sends two posts independently', async () => {
    const { useAnswer, answerState } = await import('../src/screens/use-answer');
    const a = useAnswer(() => undefined);
    const p1 = post('1');
    const p2 = post('2');
    const s1 = a.choose(p1, 'yes');
    const s2 = a.choose(p2, 'yes');
    expect(answer).toHaveBeenCalledTimes(2);
    gates.get(p1.key)!(ok);
    await s1;
    expect(answerState(p1.key).kind).toBe('sent');
    expect(answerState(p2.key).kind).toBe('sending');
    gates.get(p2.key)!({ ok: false, status: 409, error: 'already answered', signedOut: false, data: { answer: held } });
    expect(await s2).toBe(false);
    expect(answerState(p2.key).kind).toBe('conflict');
  });

  it('lets the new question send while the old one waits, even with the same timestamp', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    const p = post('waiting', { questionVersion: 'first' });
    const fresh = { ...p, questionVersion: 'next' };
    const update = vi.fn();
    const pane = useAnswer(update, true);
    const first = pane.say(p, 'No later than noon');
    const oldReceipt = gates.get(p.key)!;
    putCurrent(fresh);
    const second = pane.choose(fresh, 'yes');
    expect(answer).toHaveBeenCalledTimes(2);
    expect(answer.mock.calls[0]![2]).not.toBe(answer.mock.calls[1]![2]);
    oldReceipt({ ...ok, data: { answer: { ...held, choiceId: null, note: 'No later than noon' } } });
    expect(await first).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(pane.state(fresh).kind).toBe('sending');
    gates.get(p.key)!(ok);
    expect(await second).toBe(true);
    expect(update).toHaveBeenCalledOnce();
  });

  it.each(['a1', 'different'])('checks the answer ID when a receipt follows the live update (%s)', async (answerId) => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    const p = post('live', { questionVersion: 'first' });
    const area = useAnswer(vi.fn());
    const pending = area.choose(p, 'yes');
    const live = { ...p, needsYou: false, questionVersion: 'next', updatedAt: 'T3', answer: { ...held, answerId } };
    putCurrent(live);
    expect(area.state(live).kind).toBe('sending');
    gates.get(p.key)!(ok);
    expect(await pending).toBe(answerId === 'a1');
    expect(area.state(live).kind).not.toBe('sending');
  });

  it('keeps a read change while refreshing a conflict, even if the change is queued', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    const p = post('conflicting');
    const fresh = { ...p, answer: held, needsYou: false, updatedAt: 'T9' };
    vi.mocked(api.post).mockResolvedValueOnce({ ok: true, status: 200, data: fresh });
    const update = vi.fn();
    const send = useAnswer(update).choose(p, 'yes');
    putCurrent({ ...p, readAt: 'T2', unread: false });
    gates.get(p.key)!({ ok: false, status: 409, error: 'answered', data: { answer: held } });
    expect(await send).toBe(false);
    const [shown, change] = update.mock.calls[0]!;
    expect(shown).toMatchObject({ readAt: 'T2', unread: false, answer: held });
    expect(change({ ...p, savedAt: 'T7' })).toMatchObject({ savedAt: 'T7', answer: held });
    const later = { ...p, updatedAt: 'T10' };
    expect(change(later)).toBe(later);
  });

  it('ignores a conflict refresh whose body was cut off', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const p = post('partial-refresh');
    const update = vi.fn();
    vi.mocked(api.post).mockResolvedValueOnce({ ok: true, status: 200, data: null as unknown as PostView });
    const send = useAnswer(update).choose(p, 'yes');
    gates.get(p.key)!({ ok: false, status: 409, error: 'answered', data: { answer: held } });
    expect(await send).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    { status: 0, signedOut: true, error: 'sign-in needed' },
    { status: 401, signedOut: true, error: 'sign in again' },
    { status: 400, signedOut: false, error: 'invalid choice' },
  ])('keeps the reason for a refused send ($error)', async (failure) => {
    const { useAnswer, answerState } = await import('../src/screens/use-answer');
    const a = useAnswer(() => undefined);
    const p = post('3');
    const s = a.choose(p, 'yes');
    gates.get(p.key)!({ ok: false, ...failure });
    expect(await s).toBe(false);
    expect(answerState(p.key).kind).toBe('idle');
    expect(showToast).toHaveBeenCalledWith(`Not sent: ${failure.error}`);
  });

  it('builds the answered post from the post the page holds now', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const { putCurrent } = await import('../src/lib/current-post');
    let shown: PostView | null = null;
    const a = useAnswer((p) => { shown = p; });
    const rendered = post('4');
    const s = a.choose(rendered, 'yes');
    // A read mark lands while the answer is on its way.
    putCurrent({ ...rendered, readAt: 'T9', unread: false });
    gates.get(rendered.key)!(ok);
    await s;
    expect(shown).toMatchObject({ readAt: 'T9', unread: false, needsYou: false, answer: held });
  });

  it('reuses one request id for a retry after a failed send, and makes a new one per post', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const a = useAnswer(() => undefined);
    const p = post('1');
    const first = a.choose(p, 'yes');
    gates.get(p.key)!(lost);
    expect(await first).toBe(false);
    const retry = a.choose(p, 'yes');
    gates.get(p.key)!(ok);
    expect(await retry).toBe(true);
    const keys = answer.mock.calls.map((c) => c[2]);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    const other = a.choose(post('2'), 'yes');
    expect(answer.mock.calls[2]![2]).not.toBe(keys[0]);
    gates.get('ask:h/w/2')!(ok);
    await other;
  });

  it.each([
    ['a different choice', 'no', 'At noon'],
    ['an edited note', 'yes', 'At dusk'],
    ['a choice without the note', 'yes', undefined],
    ['just the note', undefined, 'At noon'],
  ] as const)('shows the held answer without confirming %s', async (_, choice, note) => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const p = post('edited');
    const update = vi.fn();
    const detail = useAnswer(update, true);
    const first = detail.choose(p, 'yes', 'At noon');
    gates.get(p.key)!(lost);
    expect(await first).toBe(false);
    const retry = choice ? useAnswer(update).choose(p, choice, note) : detail.say(p, note!);
    const original = { ...held, note: 'At noon' };
    gates.get(p.key)!({ ...ok, data: { ok: true, answer: original } });
    expect(await retry).toBe(false);
    expect(answer.mock.calls[1]![2]).toBe(answer.mock.calls[0]![2]);
    expect(update).toHaveBeenCalledWith({ ...p, answer: original, needsYou: false }, expect.any(Function));
    expect(detail.state(p).kind).toBe('conflict');
    expect(showToast).toHaveBeenLastCalledWith('Only your first answer was saved');
    expect(track).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('confirms an edited answer if the first send never arrived', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const p = post('never-arrived');
    const first = useAnswer(vi.fn()).choose(p, 'no');
    gates.get(p.key)!(lost);
    expect(await first).toBe(false);
    const retry = useAnswer(vi.fn(), true).choose(p, 'yes', 'At dusk');
    gates.get(p.key)!({ ...ok, data: { ok: true, answer: { ...held, note: 'At dusk' } } });
    expect(await retry).toBe(true);
    expect(track).toHaveBeenCalledExactlyOnceWith('ask_answered', { with_choice: true, with_note: true, in_detail: true });
  });

  it.each([
    { ok: true, status: 200, data: null },
    lost,
    { ...lost, status: 408 },
    { ...lost, status: 500 },
    { ...lost, status: 504 },
  ])('keeps the key when the answer is uncertain (status $status)', async (receipt) => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const p = post('partial');
    const a = useAnswer(vi.fn());
    const first = a.choose(p, 'yes');
    gates.get(p.key)!(receipt);
    expect(await first).toBe(false);
    expect(a.state(p).kind).toBe('idle');
    expect(showToast).toHaveBeenCalledWith("Couldn't confirm your answer");
    expect(track).not.toHaveBeenCalled();
    const retry = a.choose(p, 'yes');
    gates.get(p.key)!(ok);
    expect(await retry).toBe(true);
    expect(answer.mock.calls[1]![2]).toBe(answer.mock.calls[0]![2]);
    expect(track).toHaveBeenCalledExactlyOnceWith('ask_answered', { with_choice: true, with_note: false, in_detail: false });
  });

  it('still refreshes a 409 from another device even when the answers match', async () => {
    const { useAnswer } = await import('../src/screens/use-answer');
    const p = post('elsewhere');
    const update = vi.fn();
    const fresh = { ...p, answer: held, needsYou: false, updatedAt: 'T9' };
    vi.mocked(api.post).mockResolvedValueOnce({ ok: true, status: 200, data: fresh });
    const send = useAnswer(update).choose(p, 'yes');
    gates.get(p.key)!({ ok: false, status: 409, error: 'answered', signedOut: false, data: { answer: held } });
    expect(await send).toBe(false);
    expect(update).toHaveBeenCalledWith(fresh, expect.any(Function));
    expect(showToast).toHaveBeenCalledWith('Already answered somewhere else');
    expect(track).not.toHaveBeenCalled();
  });
});
