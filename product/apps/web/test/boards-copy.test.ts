// The board list and last-open board copy (lib/boards-copy.ts): what is written, and what the first paint may draw.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hiddenFilterMake } from '@humanctl/api/hidden-filter';
import type { BoardSummary, BoardView } from '@humanctl/board/views';

import { bootBoardsCopy, readBoardCopy, writeBoardsCopy } from '../src/lib/boards-copy';

const b = (boardId: string, over: Partial<BoardSummary> = {}): BoardSummary => ({ boardId, title: boardId, ...over }) as BoardSummary;
const NOW = Date.UTC(2026, 11, 10, 12);

function page(metas: Record<string, string>): void {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('document', { querySelector: (q: string) => { const n = /name="([^"]+)"/.exec(q)?.[1] ?? ''; return n in metas ? { getAttribute: () => metas[n] } : null; } });
}

describe('the board list copy', () => {
  beforeEach(() => page({ 'humanctl-person': 'u1', 'humanctl-hidden': hiddenFilterMake(['board:gone']) }));
  afterEach(() => vi.unstubAllGlobals());

  it('writes the boards that are not hidden and draws them back', () => {
    writeBoardsCopy([b('a'), b('h', { hidden: true }), b('c')], NOW);
    expect(bootBoardsCopy(NOW + 1000)?.map((x) => x.boardId)).toEqual(['a', 'c']);
  });

  it('drops a board the page filter says is hidden now', () => {
    writeBoardsCopy([b('a'), b('gone')], NOW);
    expect(bootBoardsCopy(NOW)?.map((x) => x.boardId)).toEqual(['a']);
  });

  it('draws nothing after a day, or from another person', () => {
    writeBoardsCopy([b('a')], NOW);
    expect(bootBoardsCopy(NOW + 24 * 3600_000 - 1)).not.toBeNull();
    expect(bootBoardsCopy(NOW + 24 * 3600_000 + 1)).toBeNull();
    writeBoardsCopy([b('a')], NOW);
    page({ 'humanctl-person': 'u2', 'humanctl-hidden': '0.' });
    expect(bootBoardsCopy(NOW)).toBeNull();
  });

  it('draws nothing without the person or the filter, and writes nothing without the person', () => {
    writeBoardsCopy([b('a')], NOW);
    const saved = localStorage.getItem('humanctl:boards-copy:v1')!;
    page({ 'humanctl-hidden': '0.' });
    expect(bootBoardsCopy(NOW)).toBeNull();
    writeBoardsCopy([b('a')], NOW);
    expect(localStorage.getItem('humanctl:boards-copy:v1')).toBeNull();
    page({ 'humanctl-person': 'u1' });
    localStorage.setItem('humanctl:boards-copy:v1', saved);
    expect(bootBoardsCopy(NOW)).toBeNull();
  });

  it('draws the last-open board only for its own id, and not a hidden one', () => {
    const view = { boardId: 'a', title: 'a', cardList: [] } as unknown as BoardView;
    localStorage.setItem('humanctl:board-copy:v1', JSON.stringify({ v: 1, person: 'u1', at: NOW, boardId: 'a', view }));
    expect(readBoardCopy('a', NOW)?.boardId).toBe('a');
    expect(readBoardCopy('b', NOW)).toBeNull();
    localStorage.setItem('humanctl:board-copy:v1', JSON.stringify({ v: 1, person: 'u1', at: NOW, boardId: 'gone', view: { ...view, boardId: 'gone' } }));
    expect(readBoardCopy('gone', NOW)).toBeNull();
    expect(localStorage.getItem('humanctl:board-copy:v1')).toBeNull();
  });
});
