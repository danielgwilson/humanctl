// bulkApply in lib/archive.ts skips unchanged posts, reports failures individually and offers
// one Undo for a batch archive.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PostView } from '../src/lib/api';

const calls = vi.hoisted(() => ({ read: [] as string[], archive: [] as string[], fail: new Set<string>(), toasts: [] as Array<{ message: string; action?: { label: string; onPress: () => void } }> }));

vi.mock('../src/lib/api', () => ({
  api: {
    read: async (p: PostView, read: boolean) => {
      calls.read.push(`${p.key}:${read}`);
      return calls.fail.has(p.key) ? { ok: false, error: 'down' } : { ok: true, data: { state: { readAt: read ? 'now' : null } } };
    },
    archive: async (p: PostView, on: boolean) => {
      calls.archive.push(`${p.key}:${on}`);
      return calls.fail.has(p.key) ? { ok: false, error: 'down' } : { ok: true, data: { state: { archivedAt: on ? 'now' : null } } };
    },
    seen: async (p: PostView) => ({ ok: true, data: p }),
  },
}));
vi.mock('../src/lib/toast', () => ({ showToast: (message: string, _ms?: number, action?: { label: string; onPress: () => void }) => { calls.toasts.push({ message, ...(action ? { action } : {}) }); } }));
vi.mock('../src/lib/glide', () => ({ markGlide: () => undefined }));
vi.mock('../src/lib/analytics', () => ({ track: () => undefined }));

const { bulkApply } = await import('../src/lib/archive');

const post = (key: string, over: Partial<PostView> = {}): PostView => ({ key, kind: 'note', blocks: [], needsYou: false, answer: null, readAt: null, unread: true, ...over }) as PostView;
const ignore = (): void => undefined;

beforeEach(() => {
  calls.read.length = 0;
  calls.archive.length = 0;
  calls.fail.clear();
  calls.toasts.length = 0;
});

describe('bulkApply', () => {
  it('skips posts the action does not change, with no write', async () => {
    const r = await bulkApply([post('a'), post('b', { readAt: 'x', unread: false }), post('c')], 'read', ignore);
    expect(calls.read).toEqual(['a:true', 'c:true']);
    expect(r).toMatchObject({ done: 2, skipped: 1, failed: [] });
    const u = await bulkApply([post('a')], 'unread', ignore);
    expect(u.skipped).toBe(1);
    const x = await bulkApply([post('a', { archivedAt: 'x' }), post('b')], 'archive', ignore);
    expect(calls.archive).toEqual(['b:true']);
    expect(x.skipped).toBe(1);
  });

  it('returns the failed posts and keeps the others applied', async () => {
    calls.fail.add('b');
    const seen = new Map<string, PostView>();
    const r = await bulkApply([post('a'), post('b'), post('c')], 'read', (p) => seen.set(p.key, p));
    expect(r.failed.map((p) => p.key)).toEqual(['b']);
    expect(r.done).toBe(2);
    expect(seen.get('a')?.readAt).toBeTruthy();
    expect(seen.get('b')?.readAt).toBeNull();
    expect(calls.toasts.at(-1)?.message).toBe('1 not saved');
  });

  it('archives quietly and shows one Undo for the batch, which unarchives only what was archived', async () => {
    calls.fail.add('c');
    const r = await bulkApply([post('a'), post('b'), post('c')], 'archive', ignore);
    expect(r.failed.map((p) => p.key)).toEqual(['c']);
    const withUndo = calls.toasts.filter((t) => t.action);
    expect(withUndo).toHaveLength(1);
    expect(calls.toasts.filter((t) => t.message.startsWith('Archived'))).toHaveLength(1);
    expect(withUndo[0]?.message).toBe('Archived 2, 1 not archived');
    calls.archive.length = 0;
    withUndo[0]?.action?.onPress();
    await new Promise((res) => setTimeout(res, 10));
    expect(calls.archive.sort()).toEqual(['a:false', 'b:false']);
  });
});
