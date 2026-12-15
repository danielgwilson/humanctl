import { beforeEach, expect, it, vi } from 'vitest';

import type { PostView } from '../src/lib/api';
import { currentOf, setCurrent, type UpdatePost } from '../src/lib/current-post';
import { react, setMark } from '../src/lib/actions';
import { showToast } from '../src/lib/toast';
import { setArchiveRefresh } from '../src/lib/archive';

vi.mock('../src/lib/api', () => ({
  api: { mark: vi.fn(() => response), react: vi.fn(() => response) },
}));
vi.mock('../src/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('../src/lib/toast', () => ({ showToast: vi.fn() }));
vi.mock('../src/lib/glide', () => ({ markGlide: vi.fn() }));

let finish: (value: unknown) => void;
let response: Promise<unknown>;
const refusal = { ok: false, status: 503, signedOut: false, error: 'offline' };
const changes = { title: 'Where should the band meet?', summary: 'The rehearsal room is closed.' };
const first = (): PostView => ({
  key: 'post:h/w/1', kind: 'post', host: 'h', workspace: 'w', id: '1', title: 'When is rehearsal?', summary: null, body: null, agent: null, blocks: [],
  status: null, needsYou: true, seenAt: null, createdAt: 'T0', updatedAt: 'T0', answer: null, closed: null,
  origin: { harness: null, project: null, session: null }, replies: [], pinnedAt: null, savedAt: null, snoozedUntil: null, machine: null, media: [], reactions: [],
});

function resetResponse(): void {
  response = new Promise((resolve) => { finish = resolve; });
}

beforeEach(() => {
  setCurrent(null);
  vi.clearAllMocks();
  setArchiveRefresh(async () => undefined);
  resetResponse();
});

for (const action of ['Save', 'Reaction']) {
  for (const accepted of [false, true]) {
    it(`keeps the newer question when ${action} is ${accepted ? 'saved' : 'refused'} before React draws the update`, async () => {
      let current = first();
      setCurrent([current]);
      const draw: UpdatePost = (p, change) => { current = change ? change(current) : p; };
      const sending = action === 'Save' ? setMark(current, 'saved', true, draw) : react(current, '👍', draw);
      current = { ...current, ...changes };
      finish(accepted ? { ok: true, data: {
        marks: { savedAt: 'T1', pinnedAt: null, snoozedUntil: null },
        reactions: [{ emoji: '👍', count: 1, mine: true }],
      } } : refusal);
      await sending;
      expect(current).toMatchObject(changes);
      expect(current.savedAt).toBe(action === 'Save' && accepted ? 'T1' : null);
      expect(current.reactions).toHaveLength(action === 'Reaction' && accepted ? 1 : 0);
    });
  }
}

it('keeps a fresh question and a pin when Undo is tapped on an older Save', async () => {
  let current = first();
  const draw: UpdatePost = (p, change) => { current = change ? change(current) : p; setCurrent([current]); };
  const sending = setMark(current, 'saved', true, draw);
  const undo = vi.mocked(showToast).mock.calls[0]![2]!;
  current = { ...current, ...changes, pinnedAt: 'T2' };
  setCurrent([current]);
  undo.onPress();
  finish(refusal);
  await sending;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(current).toMatchObject({ ...changes, savedAt: null, pinnedAt: 'T2' });
});

it('retains the last confirmed state when two quick marks and two reactions fail', async () => {
  const p = first();
  const draw: UpdatePost = (x) => { setCurrent([x]); };
  setCurrent([p]);
  const writes = [
    setMark(p, 'saved', true, draw), setMark(currentOf(p), 'saved', false, draw),
    setMark(currentOf(p), 'pinned', true, draw), react(p, '👍', draw), react(p, '❤️', draw),
  ];
  finish(refusal);
  await Promise.all(writes);
  expect(currentOf(p)).toMatchObject({ savedAt: null, pinnedAt: null, reactions: [] });
});

it.each([false, true])('keeps the other device’s reaction and save time after a late receipt (success %s)', async (ok) => {
  const p = first();
  const draw: UpdatePost = (x) => { setCurrent([x]); };
  setCurrent([p]);
  const writes = [setMark(p, 'saved', true, draw), react(p, '👍', draw)];
  const later = { ...p, ...changes, savedAt: 'T9', reactions: [{ emoji: '❤️', count: 1, mine: true }] };
  setCurrent([later]);
  finish(ok ? { ok, status: 200, data: { marks: { savedAt: 'T1' }, reactions: [{ emoji: '👍', count: 1, mine: true }] } } : refusal);
  await Promise.all(writes);
  expect(currentOf(p)).toEqual(later);
});

it.each(['Save', 'Reaction'])('reconciles a truncated %s receipt and releases the previous state', async (kind) => {
  const p = { ...first(), key: 'post:h/w/' + kind };
  const refresh = vi.fn(async () => undefined);
  setArchiveRefresh(refresh);
  const draw: UpdatePost = (x) => { setCurrent([x]); };
  setCurrent([p]);
  const sending = kind === 'Save' ? setMark(p, 'saved', true, draw) : react(p, '👍', draw);
  finish({ ok: true, status: 200, data: null });
  await sending;
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining('confirm'), expect.any(Number));
  const later = { ...p, ...changes, savedAt: 'T1', reactions: [{ emoji: '👍', count: 1, mine: true }] };
  setCurrent([later]);
  resetResponse();
  const inverse = kind === 'Save' ? setMark(later, 'saved', false, draw) : react(later, '👍', draw);
  finish(refusal);
  await inverse;
  expect(currentOf(p)).toEqual(later);
});
