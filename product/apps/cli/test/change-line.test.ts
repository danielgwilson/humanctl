// Each change as today's feed follow, inbox and session-start hook printed it (lib/hub.ts describeChange and
// inboxLines). Every expected line here is what today's own functions print for the same change, run on
// today's checkout (hub-live, baseline), so a wording that drifts from today's fails here.

import type { Change } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { changeLine, inboxLines, todayChange } from '../src/commands/inbox.ts';

const base = { seq: 7, ts: '2026-12-03T10:00:00.000Z', human: true, id: 'ev_1' };
const item = { type: 'post' as const, host: 'studio', workspace: 'app-1a2b', id: 'p1' };
const c = (x: Omit<Change, 'seq' | 'ts' | 'human' | 'id'>): Change => ({ ...base, ...x });

describe("each change in today's words", () => {
  it('prints replies, voice replies, reactions, answers, Seen, marks and closes as today', () => {
    const lines: Array<[Change, string]> = [
      [c({ kind: 'reply.add', item, text: 'ship it\nnow' }), 'reply on post p1 (studio/app-1a2b): ship it / now'],
      [c({ kind: 'reply.add', item, voice: { id: 'a1b2c3d4e5f6a1b2c3d4e5f6', seconds: 4 } }), 'voice reply on post p1 (studio/app-1a2b) (0:04, audio a1b2c3d4e5f6a1b2c3d4e5f6): (no transcript)'],
      [c({ kind: 'reply.add', item, text: 'Ship it', voice: { id: 'a1b2c3d4e5f6a1b2c3d4e5f6', seconds: 75.4 } }), 'voice reply on post p1 (studio/app-1a2b) (1:15, audio a1b2c3d4e5f6a1b2c3d4e5f6): Ship it'],
      [c({ kind: 'reaction.set', item, emoji: '👍', on: true }), 'react 👍 on post p1 (studio/app-1a2b)'],
      [c({ kind: 'reaction.set', item, emoji: '👍', on: false }), 'unreact 👍 on post p1 (studio/app-1a2b)'],
      [c({ kind: 'ask.answer', item: { ...item, type: 'ask' }, choice: 'build', text: 'go\nnow' }), 'answer on ask p1 (studio/app-1a2b): build · go / now'],
      [c({ kind: 'post.answer', item, choice: 'build' }), 'answer on post p1 (studio/app-1a2b): build'],
      [c({ kind: 'post.seen', item, on: true }), 'seen post p1 (studio/app-1a2b)'],
      [c({ kind: 'post.seen', item, on: false }), 'marked unread post p1 (studio/app-1a2b)'],
      [c({ kind: 'post.seen', item: { ...item, type: 'note' }, on: true }), 'seen note p1 (studio/app-1a2b)'],
      [c({ kind: 'mark.set', item, mark: 'saved', on: true }), 'saved post p1 (studio/app-1a2b)'],
      [c({ kind: 'mark.set', item, mark: 'pinned', on: false }), 'unpinned post p1 (studio/app-1a2b)'],
      [c({ kind: 'mark.set', item, mark: 'snoozed', on: true, until: '2026-12-04T08:00:00.000Z' }), 'snoozed post p1 (studio/app-1a2b) until 2026-12-04T08:00:00.000Z'],
      [c({ kind: 'post.close', item }), 'post.close on post p1 (studio/app-1a2b)'],
    ];
    for (const [change, line] of lines) {
      expect(changeLine(change)).toBe(line);
      expect(todayChange(change).line).toBe(line);
    }
  });

  it('prints board votes, undos and pins as today, a pin as a board note even beside its feed post', () => {
    const pin = c({ kind: 'pin.set', text: 'pin 1 (middle left): Too dark', vote: { board: 'lamps', card: 'c1', n: 1, action: 'pin', pin: 1 } });
    expect(todayChange(pin)).toMatchObject({ kind: 'board-note', vote: { board: 'lamps', n: 1, pin: 1 }, cursor: '7' });
    expect(changeLine(pin)).toBe('note on board lamps #1: pin 1 (middle left): Too dark');
    expect(changeLine({ ...pin, item: { type: 'post', host: 'mac', workspace: 'boards', id: 'board-lamps' } })).toBe('note on board lamps #1: pin 1 (middle left): Too dark');
    expect(changeLine(c({ kind: 'vote.set', vote: { board: 'lamps', card: 'c3', n: 3, v: 'love', action: 'vote' } }))).toBe('vote love on board lamps #3 c3');
    const undo = c({ kind: 'vote.set', vote: { board: 'lamps', card: 'c3', n: 3, v: '', action: 'undo' } });
    expect(todayChange(undo)).toMatchObject({ kind: 'vote', vote: { action: 'undo', v: '' } });
    expect(changeLine(undo)).toBe('vote (cleared) on board lamps #3 c3 (undo)');
  });

  it("groups the inbox as today: a board's votes on one line, a card's latest note only", () => {
    const items = [
      c({ kind: 'vote.set', vote: { board: 'lamps', card: 'c1', n: 1, v: 'love', action: 'vote' } }),
      c({ kind: 'board_note.set', text: 'first', vote: { board: 'lamps', card: 'c1', n: 1, action: 'note' } }),
      c({ kind: 'reply.add', item, text: 'ok' }),
      c({ kind: 'vote.set', vote: { board: 'lamps', card: 'c2', n: 2, v: 'no', action: 'vote' } }),
      c({ kind: 'vote.set', vote: { board: 'lamps', card: 'c1', n: 1, v: 'maybe', action: 'vote' } }),
      c({ kind: 'board_note.set', text: 'second', vote: { board: 'lamps', card: 'c1', n: 1, action: 'note' } }),
    ];
    expect(inboxLines(items)).toEqual(['reply on post p1 (studio/app-1a2b): ok', 'note on board lamps #1: second', '3 votes on board lamps: #1 maybe, #2 no']);
    expect(inboxLines(items, (x) => (x.item ? `  [${x.item.workspace}]` : ''))).toEqual(['reply on post p1 (studio/app-1a2b): ok  [app-1a2b]', 'note on board lamps #1: second', '3 votes on board lamps: #1 maybe, #2 no']);
  });

  it('says "the server" where today said "the hub", for a change with no item and no board', () => {
    expect(changeLine(c({ kind: 'post.put' }))).toBe('post.put on the server');
  });
});
