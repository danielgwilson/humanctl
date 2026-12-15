// Retry an unsent vote only if the server holds an earlier write from this device or the unchanged initial vote.

import { describe, expect, it } from 'vitest';

import { failCode, keepAfter, newWriteId, outboxKey, pageStore, voteOutbox, type OutboxStore, type ServerVote } from '../src/vote-outbox.ts';

function memory(): OutboxStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: (k) => { data.delete(k); } };
}
const KEY = outboxKey('b', 'robin');
const sv = (id: string | null, v: string, at: string | null = null): ServerVote => ({ id, v, at });
/** The server's agree, from an earlier write of this device. */
const AGREE = sv('w0', 'agree', '2026-12-03T10:00:00.000Z');
const again = (st: OutboxStore, held: Record<string, ServerVote>): string[] => voteOutbox(st, KEY).resend(new Map(Object.entries(held))).map((u) => `${u.cardId}:${u.v}:${u.id}`);

describe('the vote outbox', () => {
  it('keeps a queued answer until the server takes that write', () => {
    const st = memory();
    const o = voteOutbox(st, KEY);
    o.queued('c1', 'disagree', 'w1', AGREE, {});
    o.queued('c1', 'partly', 'w2', AGREE, {});
    o.acked('c1', 'w1');
    expect(st.data.has(KEY)).toBe(true);
    o.acked('c1', 'w2');
    expect(st.data.has(KEY)).toBe(false);
  });

  it('sends the newest again, under its own id, when nothing changed since the run began', () => {
    const st = memory();
    voteOutbox(st, KEY).queued('c1', '', 'w1', AGREE, { undo: true });
    expect(voteOutbox(st, KEY).resend(new Map([['c1', AGREE]]))).toEqual([{ cardId: 'c1', v: '', id: 'w1', ids: [], base: AGREE, undo: true }]);
    expect(st.data.has(KEY)).toBe(true);
  });

  it('sends the newest again when the server holds one of this run\'s earlier writes', () => {
    const st = memory();
    const o = voteOutbox(st, KEY);
    o.queued('c1', 'partly', 'w1', AGREE, {});
    o.queued('c1', 'disagree', 'w2', AGREE, {});
    expect(again(st, { c1: sv('w1', 'partly', '2026-12-03T10:01:00.000Z') })).toEqual(['c1:disagree:w2']);
  });

  it('preserves another device’s vote even when it matches an answer in the local queue', () => {
    const st = memory();
    const o = voteOutbox(st, KEY);
    o.queued('c1', 'partly', 'w1', AGREE, {});
    o.queued('c1', 'disagree', 'w2', AGREE, {});
    // Device B answered Partly: the same answer as w1, under B's write.
    expect(again(st, { c1: sv('b1', 'partly', '2026-12-03T10:02:00.000Z') })).toEqual([]);
    expect(st.data.has(KEY)).toBe(false);
  });

  it('preserves another device’s vote that restores the initial answer', () => {
    const st = memory();
    voteOutbox(st, KEY).queued('c1', 'disagree', 'w1', AGREE, {});
    // Device B went Partly, then back to Agree: the same answer as when the run began, under B's write.
    expect(again(st, { c1: sv('b2', 'agree', '2026-12-03T10:03:00.000Z') })).toEqual([]);
    // And with no write id at all (a token's write), only an unchanged answer and time count as unchanged.
    voteOutbox(st, KEY).queued('c2', 'agree', 'w3', sv(null, '', null), {});
    voteOutbox(st, KEY).queued('c3', 'agree', 'w4', sv(null, 'partly', '2026-12-03T09:00:00.000Z'), {});
    expect(again(st, { c2: sv(null, '', null), c3: sv(null, 'partly', '2026-12-03T10:04:00.000Z') })).toEqual(['c2:agree:w3']);
  });

  it('drops an answer that landed, and one for a card gone from the board', () => {
    const st = memory();
    const o = voteOutbox(st, KEY);
    o.queued('c1', 'agree', 'w1', sv(null, '', null), {});
    o.queued('c2', 'agree', 'w2', sv(null, '', null), {});
    expect(again(st, { c1: sv('w1', 'agree', '2026-12-03T10:05:00.000Z') })).toEqual([]);
    expect(st.data.has(KEY)).toBe(false);
  });

  it('forgets an answer whose newest write was refused', () => {
    const st = memory();
    const o = voteOutbox(st, KEY);
    o.queued('c1', 'agree', 'w1', sv(null, '', null), {});
    o.dropped('c1', 'w1');
    expect(again(st, { c1: sv(null, '', null) })).toEqual([]);
  });

  it('an old refusal cannot drop a newer vote from another opening', () => {
    const st = memory();
    const old = voteOutbox(st, KEY);
    old.queued('c1', 'disagree', 'w1', AGREE, {});
    voteOutbox(st, KEY).queued('c1', 'partly', 'w2', AGREE, {});
    old.dropped('c1', 'w1');
    expect(again(st, { c1: AGREE })).toEqual(['c1:partly:w2']);
  });

  it('keeps boards and voters apart, and works on without storage', () => {
    const st = memory();
    voteOutbox(st, outboxKey('b', 'robin')).queued('c1', 'agree', 'w1', sv(null, '', null), {});
    expect(voteOutbox(st, outboxKey('b', 'sam')).resend(new Map([['c1', sv(null, '', null)]]))).toEqual([]);
    expect(voteOutbox(st, outboxKey('a', 'robin')).resend(new Map([['c1', sv(null, '', null)]]))).toEqual([]);
    const off: OutboxStore = { get: () => { throw new Error('off'); }, set: () => { throw new Error('off'); }, remove: () => { throw new Error('off'); } };
    const o = voteOutbox(off, KEY);
    expect(() => { o.queued('c1', 'agree', 'w1', sv(null, '', null), {}); o.acked('c1', 'w1'); }).not.toThrow();
    expect(o.resend(new Map([['c1', sv(null, '', null)]]))).toEqual([]);
  });

  it('keeps a write that may not have reached the server, and drops a refusal', () => {
    expect([0, 500, 502, 503].map((status) => keepAfter({ status, signedOut: false }))).toEqual([true, true, true, true]);
    expect([400, 404, 409, 422].map((status) => keepAfter({ status, signedOut: false }))).toEqual([false, false, false, false]);
    expect(keepAfter({ status: 401, signedOut: true })).toBe(true);
    expect(keepAfter({ status: 403, signedOut: true })).toBe(true);
  });

  it('makes a new write id each time', () => {
    expect(new Set(Array.from({ length: 50 }, () => newWriteId())).size).toBe(50);
  });

  it('maps failed writes to the corresponding error code', () => {
    expect([0, 500, 503].map((status) => failCode({ status, signedOut: false }))).toEqual(['unavailable', 'unavailable', 'unavailable']);
    expect(failCode({ status: 0, signedOut: true })).toBe('unavailable');
    expect(failCode({ status: 401, signedOut: true })).toBe('not_granted');
    expect([400, 403, 404, 429].map((status) => failCode({ status, signedOut: false }))).toEqual(['invalid_argument', 'not_granted', 'not_found', 'resource_exhausted']);
  });

  it('retries votes from memory on the next read when storage is unavailable', () => {
    const refusing = { getItem: (): string | null => { throw new Error('blocked'); }, setItem: (): void => { throw new Error('blocked'); }, removeItem: (): void => { throw new Error('blocked'); } };
    const st = pageStore(() => refusing);
    voteOutbox(st, KEY).queued('c1', 'agree', 'w1', sv(null, '', null), {});
    expect(again(st, { c1: sv(null, '', null) })).toEqual(['c1:agree:w1']);
    voteOutbox(st, KEY).acked('c1', 'w1');
    expect(st.get(KEY)).toBeNull();
    // With storage working, it is the copy, and memory holds nothing.
    const box = new Map<string, string>();
    const working = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); }, removeItem: (k: string) => { box.delete(k); } };
    voteOutbox(pageStore(() => working), KEY).queued('c1', 'agree', 'w1', sv(null, '', null), {});
    expect(box.has(KEY)).toBe(true);
  });
});
