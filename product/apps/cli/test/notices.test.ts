// The notice debounce (src/notices.ts): pure, on an injected clock, no sleeping.

import type { Change } from '@humanctl/api';
import { describe as suite, expect, it } from 'vitest';

import { describe, Notices } from '../src/notices.ts';
import { durationMs } from '../src/commands/feed.ts';

const MIN = 60_000;
let seq = 0;
const ch = (o: Partial<Change> & { kind: string }): Change => ({ seq: ++seq, ts: '2026-12-07T10:00:00.000Z', human: true, id: `e${seq}`, ...o });
const vote = (card: string, action = 'vote'): Change => ch({ kind: 'vote.set', vote: { board: 'b1', card, action } });
const reply = (id = 'p1'): Change => ch({ kind: 'reply.add', item: { type: 'post', host: 'h', workspace: 'w', id }, text: 'hi' });

// due() no longer resets: the caller commits what it printed. These tests print everything they take.
const take = (n: Notices, now: number, all = false): ReturnType<Notices['due']> => { const d = n.due(now, all); n.commit(d, now); return d; };

suite('Notices', () => {
  it('prints nothing while the item is still active, then once after the quiet window', () => {
    const n = new Notices({ quietMs: 3 * MIN, everyMs: 10 * MIN });
    n.add(vote('c1'), 0);
    n.add(vote('c2'), 1 * MIN);
    expect(take(n, 2 * MIN)).toEqual([]);
    const due = take(n, 4 * MIN);
    expect(due).toHaveLength(1);
    expect(due[0]!.counts).toMatchObject({ cardsVoted: 2, votes: 2 });
    expect(take(n, 20 * MIN)).toEqual([]);
  });

  it('prints at most one notice per every while activity continues', () => {
    const n = new Notices({ quietMs: 3 * MIN, everyMs: 10 * MIN });
    const fired: number[] = [];
    for (let t = 0; t <= 25 * MIN; t += MIN) {
      n.add(vote(`c${t}`), t);
      if (take(n, t).length) fired.push(t / MIN);
    }
    expect(fired).toEqual([10, 20]);
  });

  it('counts replies since the last notice, and tracks items apart', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(reply('p1'), 0); n.add(reply('p1'), 0); n.add(reply('p2'), 0);
    const due = take(n, 2 * MIN);
    expect(due.map((d) => [d.id, d.counts.replies])).toEqual([['p1', 2], ['p2', 1]]);
    n.add(reply('p1'), 3 * MIN);
    expect(take(n, 5 * MIN).map((d) => d.counts.replies)).toEqual([1]);
  });

  it('an undone vote leaves the voted total; Seen counts for nothing', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(vote('c1'), 0); n.add(vote('c1', 'undo'), 0); n.add(vote('c2'), 0);
    n.add(ch({ kind: 'post.seen', item: { type: 'post', host: 'h', workspace: 'w', id: 'p9' } }), 0);
    const due = take(n, 2 * MIN);
    expect(due).toHaveLength(1);
    expect(due[0]!.counts.cardsVoted).toBe(1);
  });

  it('counts a restored answer as occupied but not a new vote without a board summary', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(ch({ kind: 'vote.set', vote: { board: 'b1', card: 'c1', action: 'undo', v: 'agree' } }), 0);
    const notice = take(n, MIN)[0]!;
    expect(n.setBoardProgress(notice, undefined)).toBeNull();
    expect(notice.counts).toMatchObject({ cardsVoted: 1, votes: 0 });
    n.add(vote('c1', 'clear'), 2 * MIN);
    expect(take(n, 3 * MIN)[0]!.counts.cardsVoted).toBe(0);
  });

  it('reports only observed votes when the board summary is unavailable', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(vote('c1'), 0);
    n.add(vote('c1'), 0);
    const line = describe(take(n, MIN)[0]!, Date.parse('2026-12-07T10:00:00.000Z'), null, null);
    expect(line.text).toBe('board "b1": 2 votes observed, last vote just now. Read: humanctl boards score b1 --cards');
  });

  it('keeps a note arriving during a flush without repeating the previous vote time', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(vote('c1'), 0);
    const first = n.due(MIN);
    n.add(ch({ kind: 'pin.set', vote: { board: 'b1', card: 'c1', action: 'pin', pin: 1 } }), MIN);
    n.commit(first, MIN);
    expect(take(n, 2 * MIN)).toMatchObject([{ counts: { votes: 0, notes: 1 }, lastVoteAt: null }]);
    expect(take(n, 3 * MIN)).toEqual([]);
  });

  it('words the line with counts, last vote time and the command to read it', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    for (let i = 0; i < 23; i += 1) n.add(ch({ kind: 'vote.set', ts: '2026-12-07T10:00:00.000Z', vote: { board: 'b1', card: `c${i}`, action: 'vote' } }), 0);
    for (let i = 0; i < 4; i += 1) n.add(ch({ kind: 'board_note.set', vote: { board: 'b1', card: `c${i}`, action: 'note' } }), 0);
    const line = describe(take(n, MIN)[0]!, Date.parse('2026-12-07T10:03:00.000Z'), 'Research', 40);
    expect(line.text).toBe('board "Research": 23 of 40 cards voted, 4 notes, last vote 3 min ago. Read: humanctl boards score b1 --cards');
    const r = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    r.add(reply(), 0); r.add(reply(), 0);
    expect(describe(take(r, MIN)[0]!, 0, 'y', null).text).toBe('post "y": 2 replies. Read: humanctl posts replies post:h/w/p1');
  });

  it('does not suggest an unsafe or rewritten address from a change', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(reply('two words'), 0);
    for (const workspace of ['other folder', 'two/parts']) {
      n.add(ch({ kind: 'reply.add', item: { type: 'post', id: 'p', host: 'h', workspace } }), 0);
    }
    expect(take(n, MIN).map((x) => describe(x, 0, null, null).read)).toEqual(['humanctl inbox', 'humanctl inbox', 'humanctl inbox']);
  });

  it('a new burst after a long gap waits for its quiet window', () => {
    const n = new Notices({ quietMs: 3 * MIN, everyMs: 10 * MIN });
    n.add(reply(), 0);
    expect(take(n, 4 * MIN)).toHaveLength(1);
    n.add(reply(), 60 * MIN);
    expect(take(n, 60 * MIN + 5000)).toEqual([]);
    expect(take(n, 64 * MIN)).toHaveLength(1);
  });

  it('a pin counts as a note; all releases items still inside the quiet window', () => {
    const n = new Notices({ quietMs: 3 * MIN, everyMs: 10 * MIN });
    n.add(ch({ kind: 'pin.set', vote: { board: 'b1', card: 'c1', action: 'pin', pin: 1 } }), 0);
    expect(take(n, MIN)).toEqual([]);
    const all = take(n, MIN, true);
    expect(all).toHaveLength(1);
    expect(all[0]!.counts.notes).toBe(1);
  });

  it('parses durations', () => {
    expect(durationMs('3m', '--quiet')).toBe(180_000);
    expect(durationMs('90', '--quiet')).toBe(90_000);
    expect(() => durationMs('soon', '--quiet')).toThrow(/duration/);
  });
});
