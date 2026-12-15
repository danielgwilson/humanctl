// Ignore responses to older requests and requests for another board when updating read status.

import { describe, expect, it } from 'vitest';

import { initialRead, isCurrent, oncePerRender, readReducer, type ReadAction, type ReadState } from '../src/read-state.ts';

const run = (s: ReadState, ...a: ReadAction[]): ReadState => a.reduce(readReducer, s);
const kept = { boardId: 'a', cardId: 'c1', v: 'agree', code: '503' };

describe('read status', () => {
  it('starts loading and a good read makes it ready', () => {
    const s = run(initialRead('a'), { type: 'start', boardId: 'a', id: 1 }, { type: 'result', boardId: 'a', id: 1, read: 'ready' });
    expect(s.read).toBe('ready');
  });

  it('missing, signed out, failed and hidden each clear on the next good read', () => {
    for (const bad of ['missing', 'signedOut', 'failed', 'hidden'] as const) {
      let s = run(initialRead('a'), { type: 'start', boardId: 'a', id: 1 }, { type: 'result', boardId: 'a', id: 1, read: bad });
      expect(s.read).toBe(bad);
      s = run(s, { type: 'start', boardId: 'a', id: 2 }, { type: 'result', boardId: 'a', id: 2, read: 'ready' });
      expect(s.read).toBe('ready');
    }
  });

  it('ignores a result of an older request', () => {
    const s = run(initialRead('a'), { type: 'start', boardId: 'a', id: 1 }, { type: 'start', boardId: 'a', id: 2 },
      { type: 'result', boardId: 'a', id: 2, read: 'ready' }, { type: 'result', boardId: 'a', id: 1, read: 'missing' });
    expect(s.read).toBe('ready');
    expect(isCurrent(s, 'a', 1)).toBe(false);
    expect(isCurrent(s, 'a', 2)).toBe(true);
  });

  it('ignores a result for the board the page left, also with the newest id', () => {
    let s = run(initialRead('a'), { type: 'start', boardId: 'a', id: 1 });
    s = run(s, { type: 'board', boardId: 'b' }, { type: 'start', boardId: 'b', id: 2 });
    expect(s.read).toBe('loading');
    s = run(s, { type: 'result', boardId: 'a', id: 1, read: 'missing' }, { type: 'result', boardId: 'a', id: 2, read: 'missing' });
    expect(s.read).toBe('loading');
    expect(run(s, { type: 'result', boardId: 'b', id: 2, read: 'ready' }).read).toBe('ready');
  });

  it('keeps answers by board across a move, and a board action for the same board changes nothing', () => {
    const s = run(initialRead('a'), { type: 'keep', key: 'a/c1', entry: kept }, { type: 'board', boardId: 'b' });
    expect(s.kept.get('a/c1')).toEqual(kept);
    expect(readReducer(s, { type: 'board', boardId: 'b' })).toBe(s);
  });

  it('unkeep removes one answer and is a no-op for one not kept', () => {
    const s = run(initialRead('a'), { type: 'keep', key: 'a/c1', entry: kept });
    expect(readReducer(s, { type: 'unkeep', key: 'a/c2' })).toBe(s);
    expect(readReducer(s, { type: 'unkeep', key: 'a/c1' }).kept.size).toBe(0);
  });
});

describe('oncePerRender (double answer)', () => {
  it('lets the first call through and drops the second before the next render', () => {
    const g = oncePerRender();
    g.render();
    expect([g.take(), g.take()]).toEqual([true, false]);
  });

  it('lets one through again after each render', () => {
    const g = oncePerRender();
    g.render();
    g.take();
    g.render();
    expect(g.take()).toBe(true);
  });
});
