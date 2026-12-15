// A stale read cannot undo a write. After a burst of reactions, keep the last one.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PostView, ReactionView } from '../src/lib/api';
import type { UpdatePost } from '../src/lib/current-post';

const gates: Array<(r: unknown) => void> = [];
const gate = (): Promise<unknown> => new Promise((res) => { gates.push(res); });
vi.mock('../src/lib/api', () => ({
  api: {
    archive: vi.fn(() => gate()),
    notInterested: vi.fn(() => gate()),
    read: vi.fn(() => gate()),
    react: vi.fn(() => gate()),
  },
}));
vi.mock('../src/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('../src/lib/toast', () => ({ showToast: vi.fn() }));
vi.mock('../src/lib/glide', () => ({ markGlide: vi.fn() }));

const post = (over: Partial<PostView> = {}): PostView => ({
  key: 'post:h/w/1', kind: 'post', host: 'h', workspace: 'w', id: '1', title: 't', summary: null, body: null, agent: null, blocks: [],
  status: null, needsYou: false, seenAt: null, createdAt: 'T0', updatedAt: 'T0', answer: null, closed: null,
  origin: { harness: null, project: null, session: null }, replies: [], pinnedAt: null, savedAt: null, machine: null, media: [],
  ...over,
});
const tick = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

describe('read ticket', () => {
  beforeEach(async () => { gates.length = 0; (await import('../src/lib/ticket')).resetTickets(); });

  it('drops a read that began before Archive and finished after it', async () => {
    const { begin, land } = await import('../src/lib/ticket');
    const { archivePost } = await import('../src/lib/archive');
    const read = begin();
    const done = archivePost(post(), true, () => undefined, { via: 'menu', quiet: true });
    await tick();
    // The stale read lands while the write is on its way, and again after it settled.
    expect(land(read)).toBe(false);
    gates[0]!({ ok: true, status: 200, data: { state: { archivedAt: 'T1', notInterestedAt: null, readAt: null, unread: true } } });
    await done;
    expect(land(read)).toBe(false);
    // A read that began after the settle draws.
    expect(land(begin())).toBe(true);
  });

  it('recovers the lost signal only once after all pending writes settle', async () => {
    const { begin, land, writing } = await import('../src/lib/ticket');
    const old = begin();
    const read = begin();
    const first = writing();
    const second = writing();
    const retry = vi.fn(() => begin());
    const stale = vi.fn();
    expect(land(old, stale)).toBe(false);
    expect(land(read, retry)).toBe(false);
    first();
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(retry).not.toHaveBeenCalled();
    second();
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(stale).not.toHaveBeenCalled();
  });

  it('skips the retry if a newer read is underway and never adds one for a write alone', async () => {
    const { begin, land, writing } = await import('../src/lib/ticket');
    const settle = writing();
    const read = begin();
    settle();
    const retry = vi.fn();
    expect(land(read, retry)).toBe(false);
    const next = begin();
    expect(land(next, retry)).toBe(true);
    const another = writing();
    another();
    await new Promise((resolve) => setTimeout(resolve, 1));
    expect(retry).not.toHaveBeenCalled();
  });

  it('drops an older read that lands after a newer one', async () => {
    const { begin, land } = await import('../src/lib/ticket');
    const older = begin();
    const newer = begin();
    expect(land(newer)).toBe(true);
    expect(land(older)).toBe(false);
  });

  for (const first of ['archive', 'not interested', 'read'] as const) {
    it(`rolls back a refused ${first} even when another state change queues behind it`, async () => {
      const { archivePost, notInterested, setRead } = await import('../src/lib/archive');
      const { setCurrent } = await import('../src/lib/current-post');
      let shown = post({ key: 'post:h/w/' + first, readAt: null, unread: true });
      const update: UpdatePost = (p, change) => { shown = change ? change(shown) : p; };
      const read = (): Promise<boolean> => setRead(shown, true, 'open', update);
      const archive = (): Promise<boolean> => archivePost(shown, true, update, { via: 'key', quiet: true });
      const a = first === 'read' ? read() : first === 'archive' ? archive()
        : notInterested(shown, true, update, { via: 'menu', quiet: true });
      const b = first === 'read' ? archive() : read();
      await tick();
      expect(gates).toHaveLength(1);
      expect(shown.archivedAt).toBeTruthy();
      expect(shown.readAt).toBeTruthy();
      // The Feed and the currently held copy may have reached different revisions.
      shown = { ...shown, title: 'Newer', savedAt: 'latest' };
      setCurrent([{ ...shown, title: 'Other copy' }]);
      gates[0]!({ ok: false, status: 503, signedOut: false, error: 'unavailable' });
      expect(await a).toBe(false);
      await tick();
      expect(gates).toHaveLength(2);
      const state = { archivedAt: first === 'read' ? 'T2' : null, notInterestedAt: null, readAt: first === 'read' ? null : 'T2', unread: first === 'read' };
      gates[1]!({ ok: true, status: 200, data: { state } });
      expect(await b).toBe(true);
      expect(shown).toMatchObject({ ...state, title: 'Newer', savedAt: 'latest' });
      setCurrent(null);
    });
  }

  it('keeps the later Archive Undo on screen if an earlier manual Read fails', async () => {
    const { archivePost, setRead } = await import('../src/lib/archive');
    const { showToast } = await import('../src/lib/toast');
    vi.mocked(showToast).mockClear();
    let shown = post({ key: 'post:h/w/latest', readAt: null, unread: true });
    const draw: UpdatePost = (p, change) => { shown = change ? change(shown) : p; };
    const read = setRead(shown, true, 'toggle', draw, 'key');
    const archive = archivePost(shown, true, draw, { via: 'key' });
    await tick();
    gates[0]!({ ok: false, status: 503, signedOut: false, error: 'refused' });
    await read;
    await tick();
    gates[1]!({ ok: true, status: 200, data: { state: { archivedAt: 'T2', notInterestedAt: null, readAt: null, unread: true } } });
    await archive;
    expect(shown).toMatchObject({ archivedAt: 'T2', readAt: null, unread: true });
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith('Archived', 2600, expect.objectContaining({ label: 'Undo' }));
  });

  for (const kind of ['read', 'archive'] as const) {
    it(`keeps the confirmed ${kind} after a queued Undo fails`, async () => {
      const { archivePost, setRead } = await import('../src/lib/archive');
      let shown = post({ key: 'post:h/w/undo-' + kind, archivedAt: null, readAt: null, unread: true });
      const update: UpdatePost = (p, change) => { shown = change ? change(shown) : p; };
      const act = (on: boolean): Promise<boolean> => kind === 'read'
        ? setRead(shown, on, 'toggle', update)
        : archivePost(shown, on, update, { via: 'key', quiet: true });
      const a = act(true);
      const b = act(false);
      await tick();
      const state = { archivedAt: kind === 'archive' ? 'T3' : null, notInterestedAt: null, readAt: kind === 'read' ? 'T3' : null, unread: kind !== 'read' };
      gates[0]!({ ok: true, status: 200, data: { state } });
      expect(await a).toBe(true);
      await tick();
      gates[1]!({ ok: false, status: 503, signedOut: false, error: 'refused' });
      expect(await b).toBe(false);
      expect(shown).toMatchObject(kind === 'read' ? { readAt: 'T3', unread: false } : { archivedAt: 'T3' });
    });

    it(`restores the original after two refused ${kind} changes`, async () => {
      const { archivePost, setRead } = await import('../src/lib/archive');
      let shown = post({ key: 'post:h/w/double-' + kind, archivedAt: null, readAt: null, unread: true });
      const update: UpdatePost = (p, change) => { shown = change ? change(shown) : p; };
      const send = (on: boolean): Promise<boolean> => kind === 'read'
        ? setRead(shown, on, 'toggle', update)
        : archivePost(shown, on, update, { via: 'key', quiet: true });
      const a = send(true);
      const b = send(false);
      await tick();
      const refusal = { ok: false, status: 503, signedOut: false, error: 'unavailable' };
      gates[0]!(refusal);
      await a;
      await tick();
      gates[1]!(refusal);
      await b;
      expect(shown).toMatchObject({ archivedAt: null, readAt: null, unread: true });
    });
  }

  it('keeps the last of a burst of reactions', async () => {
    const { react } = await import('../src/lib/actions');
    const { api } = await import('../src/lib/api');
    const { putCurrent } = await import('../src/lib/current-post');
    let shown = post();
    const draw = (p: PostView): void => { shown = p; putCurrent(p); };
    const mine = (emoji: string): ReactionView => ({ emoji, count: 1, mine: true });
    const a = react(shown, '👍', draw);
    await Promise.resolve();
    // The second tap builds on the first one's optimistic list, not on the render's copy.
    const b = react(shown, '❤️', draw);
    expect(shown.reactions?.map((r) => r.emoji)).toEqual(['👍', '❤️']);
    await tick();
    // One write at a time: the second waits for the first.
    expect(api.react).toHaveBeenCalledTimes(1);
    gates[0]!({ ok: true, status: 200, data: { ok: true, reactions: [mine('👍')] } });
    await a;
    // The first's answer is not drawn over the second tap.
    expect(shown.reactions?.map((r) => r.emoji)).toEqual(['👍', '❤️']);
    await tick();
    expect(api.react).toHaveBeenCalledTimes(2);
    gates[1]!({ ok: true, status: 200, data: { ok: true, reactions: [mine('👍'), mine('❤️')] } });
    await b;
    expect(shown.reactions?.map((r) => r.emoji)).toEqual(['👍', '❤️']);
  });
});
