// A refresh that starts before a read mark saves must never revert it. The mock holds api.read
// so the overlapping feed request returns the previous state.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PostView } from '../src/lib/api';

let openWrite: () => void = () => undefined;
vi.mock('../src/lib/api', () => ({
  api: {
    read: vi.fn(async (_p: PostView, read: boolean) => {
      await new Promise<void>((res) => { openWrite = res; });
      return { ok: true, data: { state: { archivedAt: null, notInterestedAt: null, readAt: read ? 'T1' : null, unread: !read } } };
    }),
    seen: vi.fn(),
  },
}));
vi.mock('../src/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('../src/lib/toast', () => ({ showToast: vi.fn() }));
vi.mock('../src/lib/glide', () => ({ markGlide: vi.fn() }));

const post = (over: Partial<PostView> = {}): PostView => ({
  key: 'post:h/w/1', kind: 'post', host: 'h', workspace: 'w', id: '1', title: 't', summary: null, body: null, agent: null, blocks: [],
  status: null, needsYou: false, seenAt: null, createdAt: 'T0', updatedAt: 'T0', answer: null, closed: null,
  origin: { harness: null, project: null, session: null }, replies: [], pinnedAt: null, savedAt: null, machine: null, media: [],
  readAt: null, unread: true, ...over,
});

describe('read status during a refresh', () => {
  beforeEach(() => { vi.useRealTimers(); });

  it('keeps the read over a stale feed read that began before the write settled', async () => {
    const { setRead, keepReads, unreadOf } = await import('../src/lib/archive');
    let shown = post();
    const began = Date.now();
    const staleFeed = [post()];
    const done = setRead(shown, true, 'toggle', (p) => { shown = p; }, 'swipe');
    expect(unreadOf(shown)).toBe(false);
    // The stale read lands while the write is on its way, and again after it settled.
    expect(unreadOf(keepReads(staleFeed, began)[0]!)).toBe(false);
    await Promise.resolve(); await Promise.resolve();
    openWrite();
    await done;
    expect(unreadOf(keepReads(staleFeed, began)[0]!)).toBe(false);
    // A read that began after the settle is the server's word and passes as it is.
    const fresh = [post({ readAt: null, unread: true })];
    expect(unreadOf(keepReads(fresh, Date.now() + 1)[0]!)).toBe(true);
  });

  it('keeps Mark as unread over a stale feed read too', async () => {
    const { setRead, keepReads, unreadOf } = await import('../src/lib/archive');
    let shown = post({ key: 'post:h/w/2', id: '2', readAt: 'T0', unread: false });
    const began = Date.now();
    const done = setRead(shown, false, 'toggle', (p) => { shown = p; }, 'menu');
    await Promise.resolve(); await Promise.resolve();
    openWrite();
    await done;
    expect(unreadOf(keepReads([post({ key: 'post:h/w/2', id: '2', readAt: 'T0', unread: false })], began)[0]!)).toBe(true);
  });

  for (const ok of [true, false]) {
    it(`keeps the current thread, answer, visibility and archive when Read ${ok ? 'succeeds' : 'fails'}`, async () => {
      const { setRead, keepReads } = await import('../src/lib/archive');
      const { api } = await import('../src/lib/api');
      const { putCurrent, setCurrent } = await import('../src/lib/current-post');
      const original = post({ key: `post:h/w/late-${ok}`, needsYou: true });
      let shown = original;
      const draw = (x: PostView): void => { shown = x; putCurrent(x); };
      if (!ok) vi.mocked(api.read).mockImplementationOnce(async () => {
        await new Promise<void>((res) => { openWrite = res; });
        return { ok: false, error: 'offline', status: 503, signedOut: false, data: null };
      });
      const began = Date.now();
      const done = setRead(original, true, 'open', draw);
      await Promise.resolve(); await Promise.resolve();
      const next = post({
        key: original.key, title: 'Iris', updatedAt: 'T2', savedAt: 'T1', archivedAt: 'T2', hidden: true,
        answer: { answerId: 'a', voterId: 'ash', choiceId: 'left', note: null, at: 'T2', via: 'page', outcome: 'held' },
        replies: [{ replyId: 'r', from: 'human', name: 'Ash', text: 'My note', at: 'T3' }],
      });
      draw(next);
      const through = keepReads([next], began)[0];
      openWrite();
      expect(await done).toBe(ok);
      expect(through?.unread).toBe(false);
      expect(shown).toEqual({ ...next, readAt: ok ? 'T1' : null, unread: !ok });
      setCurrent(null);
    });
  }

  it('leaves a different creation at the same label alone', async () => {
    const { setRead, keepReads } = await import('../src/lib/archive');
    const { setCurrent } = await import('../src/lib/current-post');
    const original = post({ key: 'post:h/w/reused' });
    let shown = original;
    const began = Date.now();
    const done = setRead(original, true, 'open', (p) => { shown = p; });
    await Promise.resolve(); await Promise.resolve();
    const replacement = post({ key: original.key, createdAt: 'Other', title: 'Replacement' });
    setCurrent([replacement]);
    openWrite();
    await done;
    expect(keepReads([replacement], began)).toEqual([replacement]);
    expect(shown).toEqual(replacement);
    setCurrent(null);
  });

  for (const read of [true, false]) {
    it(`keeps an archived review and its prior read stamp when Seen(${read}) succeeds but Read fails`, async () => {
      const { setRead } = await import('../src/lib/archive');
      const { api } = await import('../src/lib/api');
      const original = post({ key: 'post:h/w/seen-' + read, needsYou: read, seenAt: read ? null : 'before',
        readAt: 'opened', unread: read, archivedAt: 'filed', notInterestedAt: 'filed' });
      const ack = { needsYou: !read, seenAt: read ? 'now' : null };
      // The Seen route returns a plain post without any item-state fields.
      const bare = post({ key: original.key, ...ack });
      delete bare.readAt;
      delete bare.unread;
      vi.mocked(api.seen).mockResolvedValueOnce({ ok: true, status: 200, data: bare });
      vi.mocked(api.read).mockResolvedValueOnce({ ok: false, status: 503, signedOut: false, error: 'offline' });
      let shown = original;
      const done = setRead(shown, read, 'toggle', (p, change) => { shown = change ? change(shown) : p; }, 'menu');
      const arrived = { ...shown, savedAt: 'later', replies: [{ replyId: 'r', from: 'human' as const, name: 'Ash', text: 'Wait', at: 'later' }] };
      shown = arrived;
      expect(await done).toBe(false);
      expect(shown).toEqual({ ...arrived, ...ack, unread: !read });
    });
  }

  it('keeps a later display change out of the request following Seen', async () => {
    const { setRead } = await import('../src/lib/archive');
    const { setCurrent } = await import('../src/lib/current-post');
    const { api } = await import('../src/lib/api');
    const original = post({ key: 'post:h/w/visible', needsYou: true });
    const seen = { ...original, needsYou: false, seenAt: 'T1' };
    vi.mocked(api.seen).mockResolvedValueOnce({ ok: true, status: 200, data: seen });
    vi.mocked(api.read).mockResolvedValueOnce({ ok: false, status: 403, signedOut: false, error: 'unavailable' });
    const draw = vi.fn();
    const done = setRead(original, true, 'toggle', draw, 'menu');
    setCurrent([{ ...original, hidden: true }]);
    expect(await done).toBe(false);
    expect(draw.mock.lastCall?.[0].hidden).toBe(true);
    expect(api.read).toHaveBeenLastCalledWith(seen, true, 'toggle');
    setCurrent(null);
  });

  it('does not follow a delayed Seen with a Read on a replacement', async () => {
    const { setRead } = await import('../src/lib/archive');
    const { setCurrent } = await import('../src/lib/current-post');
    const { api } = await import('../src/lib/api');
    const original = post({ key: 'post:h/w/replaced', needsYou: true });
    vi.mocked(api.seen).mockResolvedValueOnce({ ok: true, status: 200, data: { ...original, needsYou: false, seenAt: 'T1' } });
    vi.mocked(api.read).mockClear().mockResolvedValueOnce({ ok: false, status: 503, signedOut: false, error: 'offline' });
    const update = vi.fn();
    const done = setRead(original, true, 'toggle', update, 'menu');
    setCurrent([{ ...original, createdAt: 'replacement' }]);
    expect(await done).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(api.read).not.toHaveBeenCalled();
    setCurrent(null);
  });
});
