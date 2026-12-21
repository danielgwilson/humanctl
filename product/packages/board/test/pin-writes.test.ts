// Queue pin writes per card and restore only the last list accepted by the server.

import { describe, expect, it } from 'vitest';

import { pinKey } from '../src/busy.ts';
import { pinWriter } from '../src/pin-writes.ts';
import type { BoardResult, PinView } from '../src/views.ts';

const pin = (n: number, text: string): PinView => ({ n, x: 0.5, y: 0.5, text, t: 't' });

function harness() {
  const sent: Array<{ list: number[]; previous: PinView | undefined; hidden: boolean; keepalive: boolean; done: (r: BoardResult<unknown>) => void }> = [];
  const shown: PinView[][] = [];
  const failures: string[] = [];
  let rereads = 0;
  const busy = new Set<string>();
  const w = pinWriter({
    boardId: 'b', voterId: 'self',
    send: (_card, body, hidden, keepalive) => new Promise((done) => { sent.push({ previous: body.previous, list: body.pins.map((p) => p.n), hidden, keepalive, done }); }),
    show: (_card, list) => { shown.push(list); },
    failed: (p, error) => { failures.push(`${p}: ${error}`); },
    reread: () => { rereads += 1; },
    busy,
  });
  return { w, sent, shown, failures, busy, rereads: () => rereads };
}
const ok = (pins: PinView[], cardId = 'c', boardId = 'b', voterId = 'self'): BoardResult<unknown> =>
  ({ ok: true, status: 200, data: { boardId, cardId, voterId, pins } });
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

describe('pin writes', () => {
  it('confirms only a reply matching the write and checks the thread on a missing receipt', async () => {
    const a = pin(1, 'Only on weekdays');
    const other = pin(1, 'Only at noon');
    const outcomes: Array<BoardResult<unknown>> = [
      { ok: false, status: 0, error: 'offline', signedOut: false },
      { ok: false, status: 503, error: 'later', signedOut: false },
      { ok: true, status: 200, data: {} },
      ok([a], 'elsewhere'), ok([a], 'c', 'elsewhere'), ok([a], 'c', 'b', 'other'),
      ok([other]),
      ok([]),
    ];
    for (const outcome of outcomes) {
      const h = harness();
      h.w.seed('c', []);
      let saved = 0;
      const errors: number[] = [];
      const one = h.w.write('c', [a], 'add', 1, { saved: () => { saved++; }, onFail: n => errors.push(n) });
      await flush();
      h.sent[0]!.done(outcome);
      await one;
      expect(saved).toBe(0);
      expect(errors).toEqual([outcome.ok ? 0 : outcome.status]);
      expect(h.rereads()).toBe(1);
      expect(h.w.now('c')).toEqual([]);
      const two = h.w.write('c', [a], 'add', 1, { saved: () => { saved++; } });
      await flush();
      expect(saved).toBe(0);
      h.sent[1]!.done(ok([a]));
      await two;
      expect(saved).toBe(1);
    }
  });

  it('checks the exact previous comment at each step of a queue', async () => {
    const h = harness();
    const a = pin(1, 'First');
    const b = pin(1, 'Second');
    h.w.seed('c', [a]);
    const one = h.w.write('c', [b], 'edit', 1);
    const two = h.w.write('c', [], 'remove', 1);
    await flush();
    expect(h.sent[0]!.previous).toEqual(a);
    h.sent[0]!.done(ok([b]));
    await one;
    await flush();
    expect(h.sent[1]!.previous).toEqual(b);
    h.sent[1]!.done(ok([]));
    await two;
    await h.w.write('c', [], 'remove', 1);
    expect(h.sent).toHaveLength(2);
    expect(h.rereads()).toBe(1);
  });

  it('rereads on a conflict even when the last write succeeds', async () => {
    const h = harness();
    h.w.seed('c', []);
    const one = h.w.write('c', [pin(1, 'A')], 'add', 1);
    const two = h.w.write('c', [pin(1, 'A'), pin(2, 'B')], 'add', 2);
    await flush();
    expect(h.sent[0]!.previous).toBeUndefined();
    h.sent[0]!.done({ ok: false, status: 409, error: 'changed', signedOut: false });
    await one;
    await flush();
    expect(h.rereads()).toBe(0);
    h.sent[1]!.done(ok([pin(1, 'A'), pin(2, 'B')]));
    await two;
    expect(h.w.now('c')).toEqual([pin(1, 'A'), pin(2, 'B')]);
    expect(h.shown.at(-1)).toEqual(h.w.now('c'));
    expect(h.rereads()).toBe(1);
  });

  it('honors keepalive and reports failed comment writes to the caller', async () => {
    const h = harness();
    h.w.seed('c', []);
    let failed = 0;
    void h.w.write('c', [{ n: 1, text: 'words', t: 't' }], 'add', 1, { keepalive: true, onFail: () => { failed += 1; } });
    await flush();
    expect(h.sent[0]!.keepalive).toBe(true);
    h.sent[0]!.done({ ok: false, status: 409, error: 'stale', signedOut: false } as BoardResult<unknown>);
    await flush();
    expect(failed).toBe(1);
  });
  it('sends one write at a time per card, in order', async () => {
    const h = harness();
    h.w.seed('c', [pin(1, 'a')]);
    const one = h.w.write('c', [pin(1, 'a'), pin(2, 'b')], 'add', 2);
    const two = h.w.write('c', [pin(1, 'a'), pin(2, 'b'), pin(3, 'c')], 'add', 3);
    await flush();
    expect(h.sent.map((s) => s.list)).toEqual([[1, 2]]);
    h.sent[0]!.done(ok([pin(1, 'a'), pin(2, 'b')]));
    await flush();
    expect(h.sent.map((s) => s.list)).toEqual([[1, 2], [1, 2, 3]]);
    h.sent[1]!.done(ok([pin(1, 'a'), pin(2, 'b'), pin(3, 'c')]));
    await Promise.all([one, two]);
    expect(h.busy.size).toBe(0);
    expect(h.w.now('c')?.map((p) => p.n)).toEqual([1, 2, 3]);
  });

  it('puts back the last list the server took, not one from before a write that succeeded', async () => {
    const h = harness();
    h.w.seed('c', [pin(1, 'a')]);
    const one = h.w.write('c', [pin(1, 'a'), pin(2, 'b')], 'add', 2);
    const two = h.w.write('c', [pin(1, 'a'), pin(2, 'b'), pin(3, 'c')], 'add', 3);
    await flush();
    h.sent[0]!.done(ok([pin(1, 'a'), pin(2, 'b')]));
    await flush();
    h.sent[1]!.done({ ok: false, status: 409, error: 'the pins changed', signedOut: false });
    await Promise.all([one, two]);
    expect(h.w.now('c')?.map((p) => p.n)).toEqual([1, 2]);
    expect(h.shown.at(-1)?.map((p) => p.n)).toEqual([1, 2]);
    expect(h.failures).toEqual(['3: the pins changed']);
    // A 409 reads the board again once the card's queue is empty; a read then seeds the server's list.
    expect(h.rereads()).toBe(1);
    h.w.seed('c', [pin(1, 'a'), pin(2, 'b'), pin(4, 'elsewhere')]);
    expect(h.w.now('c')?.map((p) => p.n)).toEqual([1, 2, 4]);
  });

  it('keeps the page\'s list from a read while a write is on its way', async () => {
    const h = harness();
    h.w.seed('c', [pin(1, 'a')]);
    const one = h.w.write('c', [pin(1, 'a'), pin(2, 'b')], 'add', 2);
    h.w.seed('c', [pin(1, 'a')]);
    expect(h.w.now('c')?.map((p) => p.n)).toEqual([1, 2]);
    await flush();
    h.sent[0]!.done(ok([pin(1, 'a'), pin(2, 'b')]));
    await one;
  });

  it('preserves the Hidden flag from the time each write was queued', async () => {
    const h = harness();
    h.w.seed('c', [pin(1, 'a')]);
    // Two pins on a shown hidden board; the second waits behind the first while Hidden goes off.
    const one = h.w.write('c', [pin(1, 'a'), pin(2, 'b')], 'add', 2, { hidden: true });
    const two = h.w.write('c', [pin(1, 'a'), pin(2, 'b'), pin(3, 'c')], 'add', 3, { hidden: true });
    await flush();
    h.sent[0]!.done(ok([pin(1, 'a'), pin(2, 'b')]));
    await flush();
    h.sent[1]!.done(ok([pin(1, 'a'), pin(2, 'b'), pin(3, 'c')]));
    await Promise.all([one, two]);
    // A write on a board nobody hid carries no flag.
    await Promise.all([h.w.write('d', [pin(1, 'x')], 'add', 1), flush().then(() => h.sent[2]!.done(ok([pin(1, 'x')], 'd')))]);
    expect(h.sent.map((x) => x.hidden)).toEqual([true, true, false]);
  });

  it('isolates writes to cards with the same ID on different boards', async () => {
    const busy = new Set<string>();
    const sent: Array<(r: BoardResult<unknown>) => void> = [];
    const make = (boardId: string) => pinWriter({
      boardId, voterId: 'self',
      send: () => new Promise((done) => { sent.push(done); }),
      show: () => undefined,
      failed: () => undefined,
      reread: () => undefined,
      busy,
    });
    void make('a').write('c1', [pin(1, 'a')], 'add', 1);
    void make('b').write('c1', [pin(1, 'b')], 'add', 1);
    await flush();
    expect(sent.length).toBe(2);
    sent[0]!(ok([pin(1, 'a')], 'c1', 'a'));
    await flush();
    // Board a's write landing leaves board b's card marked until its own write returns.
    expect([busy.has(pinKey('a', 'c1')), busy.has(pinKey('b', 'c1'))]).toEqual([false, true]);
    sent[1]!(ok([pin(1, 'b')], 'c1', 'b'));
    await flush();
    expect(busy.size).toBe(0);
  });
});
