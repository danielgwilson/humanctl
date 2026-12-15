// Queue pin writes per card and restore only the last list accepted by the server.

import { describe, expect, it } from 'vitest';

import { pinKey } from '../src/busy.ts';
import { pinWriter } from '../src/pin-writes.ts';
import type { BoardResult, PinView } from '../src/views.ts';

const pin = (n: number, text: string): PinView => ({ n, x: 0.5, y: 0.5, text, t: 't' });

function harness() {
  const sent: Array<{ list: number[]; hidden: boolean; keepalive: boolean; done: (r: BoardResult<unknown>) => void }> = [];
  const shown: PinView[][] = [];
  const failures: string[] = [];
  let rereads = 0;
  const busy = new Set<string>();
  const w = pinWriter({
    boardId: 'b',
    send: (_card, body, hidden, keepalive) => new Promise((done) => { sent.push({ list: body.pins.map((p) => p.n), hidden, keepalive, done }); }),
    show: (_card, list) => { shown.push(list); },
    failed: (p, error) => { failures.push(`${p}: ${error}`); },
    reread: () => { rereads += 1; },
    busy,
  });
  return { w, sent, shown, failures, busy, rereads: () => rereads };
}
const ok = (pins: PinView[]): BoardResult<unknown> => ({ ok: true, status: 200, data: { pins } });
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

describe('pin writes', () => {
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
    await Promise.all([h.w.write('d', [pin(1, 'x')], 'add', 1), flush().then(() => h.sent[2]!.done(ok([pin(1, 'x')])))]);
    expect(h.sent.map((x) => x.hidden)).toEqual([true, true, false]);
  });

  it('isolates writes to cards with the same ID on different boards', async () => {
    const busy = new Set<string>();
    const sent: Array<(r: BoardResult<unknown>) => void> = [];
    const make = (boardId: string) => pinWriter({
      boardId,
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
    sent[0]!(ok([pin(1, 'a')]));
    await flush();
    // Board a's write landing leaves board b's card marked until its own write returns.
    expect([busy.has(pinKey('a', 'c1')), busy.has(pinKey('b', 'c1'))]).toEqual([false, true]);
    sent[1]!(ok([pin(1, 'b')]));
    await flush();
    expect(busy.size).toBe(0);
  });
});
