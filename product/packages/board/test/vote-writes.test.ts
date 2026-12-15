// Send every vote in order per card. Only a failed latest write can restore the last accepted answer.

import { describe, expect, it } from 'vitest';

import { RETRIES, voteKey, voteWriter } from '../src/vote-writes.ts';
import type { BoardResult } from '../src/views.ts';

function harness() {
  const w = voteWriter(() => Promise.resolve());
  const busy = { has: (k: string): boolean => w.holds(k), get size(): number { return w.anyHeld() ? 1 : 0; } };
  const sent: Array<{ card: string; v: string; done: (r: BoardResult<unknown>) => void }> = [];
  const failures: Array<{ card: string; back: string; error: string }> = [];
  const write = (card: string, v: string, prev: string, board = 'b'): Promise<void> => w.write(voteKey(board, card), v, prev,
    () => new Promise((done) => { sent.push({ card, v, done }); }),
    (r, back) => { failures.push({ card, back, error: r.error }); });
  return { w, busy, sent, failures, write };
}
const ok: BoardResult<unknown> = { ok: true, status: 200, data: {} };
const no = (error: string): BoardResult<unknown> => ({ ok: false, status: 409, error, signedOut: false });
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };

describe('vote writes', () => {
  it('sends one write at a time per card, in order, and every one of them', async () => {
    const h = harness();
    void h.write('c1', 'disagree', 'agree');
    void h.write('c1', 'agree', 'disagree');
    void h.write('c1', '', 'agree');
    await flush();
    expect(h.w.pending(voteKey('b', 'c1'))).toBe('');
    // The two undos wait behind the first write; a slow first write can no longer land after them.
    expect(h.sent.map((x) => x.v)).toEqual(['disagree']);
    h.sent[0]!.done(ok);
    await flush();
    expect(h.sent.map((x) => x.v)).toEqual(['disagree', 'agree']);
    h.sent[1]!.done(ok);
    await flush();
    expect(h.sent.map((x) => x.v)).toEqual(['disagree', 'agree', '']);
    expect(h.busy.has(voteKey('b', 'c1'))).toBe(true);
    h.sent[2]!.done(ok);
    await flush();
    expect(h.busy.has(voteKey('b', 'c1'))).toBe(false);
    expect(h.failures).toEqual([]);
  });

  it('isolates votes on cards with the same ID on different boards', async () => {
    const h = harness();
    void h.write('c1', 'agree', '', 'a');
    void h.write('c1', 'disagree', '', 'b');
    await flush();
    expect(h.w.pending(voteKey('a', 'c1'))).toBe('agree');
    expect(h.w.pending(voteKey('b', 'c1'))).toBe('disagree');
    // Both go at once: they are different cards.
    expect(h.sent.length).toBe(2);
    h.sent[0]!.done(ok);
    await flush();
    // Board a's write finishing leaves board b's card busy until its own write returns.
    expect(h.w.pending(voteKey('a', 'c1'))).toBeUndefined();
    expect(h.w.pending(voteKey('b', 'c1'))).toBe('disagree');
    expect(h.busy.has(voteKey('a', 'c1'))).toBe(false);
    expect(h.busy.has(voteKey('b', 'c1'))).toBe(true);
    h.sent[1]!.done(ok);
    await flush();
    expect(h.busy.size).toBe(0);
  });

  it('lets other cards go at once', async () => {
    const h = harness();
    void h.write('c1', 'agree', '');
    void h.write('c2', 'agree', '');
    await flush();
    expect(h.sent.map((x) => x.card)).toEqual(['c1', 'c2']);
  });

  it('puts back the last answer the server took, and only for the newest write', async () => {
    const h = harness();
    void h.write('c1', 'agree', '');
    void h.write('c1', 'disagree', 'agree');
    void h.write('c1', 'partly', 'disagree');
    await flush();
    h.sent[0]!.done(ok);
    await flush();
    // An older write's failure says nothing: a newer one is queued and decides.
    h.sent[1]!.done(no('busy'));
    await flush();
    expect(h.failures).toEqual([]);
    h.sent[2]!.done(no('down'));
    await flush();
    expect(h.failures).toEqual([{ card: 'c1', back: 'agree', error: 'down' }]);
    expect(h.busy.has(voteKey('b', 'c1'))).toBe(false);
  });

  it('treats a thrown request as a failure', async () => {
    const failures: string[] = [];
    await voteWriter(() => Promise.resolve()).write(voteKey('b', 'c1'), 'agree', '', () => Promise.reject(new Error('offline')), (r, back) => { failures.push(`${r.error}:${back}`); });
    expect(failures).toEqual(['offline:']);
  });

  it('tries a write that got no answer or a 5xx again, up to three more times, and a refusal not at all', async () => {
    const tries = async (answers: Array<BoardResult<unknown>>): Promise<{ sent: number; failed: string[] }> => {
      let sent = 0;
      const failed: string[] = [];
      await voteWriter(() => Promise.resolve()).write(voteKey('b', 'c1'), 'agree', '', () => Promise.resolve(answers[Math.min(sent++, answers.length - 1)]!), (r) => { failed.push(String(r.status)); });
      return { sent, failed };
    };
    const at = (status: number): BoardResult<unknown> => ({ ok: false, status, error: 'x', signedOut: false });
    expect(await tries([at(503), ok])).toEqual({ sent: 2, failed: [] });
    expect(await tries([at(0), at(502), ok])).toEqual({ sent: 3, failed: [] });
    expect(await tries([at(503)])).toEqual({ sent: 1 + RETRIES, failed: ['503'] });
    expect(await tries([at(400)])).toEqual({ sent: 1, failed: ['400'] });
    expect(await tries([{ ok: false, status: 0, error: 'sign-in needed', signedOut: true }])).toEqual({ sent: 1, failed: ['0'] });
  });

  it('reports one state per card: queued, inFlight, acked, then none', async () => {
    const h = harness();
    const k = voteKey('b', 'c1');
    void h.write('c1', 'agree', '');
    expect(h.w.status(k)).toBe('queued');
    await flush();
    expect(h.w.status(k)).toBe('inFlight');
    h.sent[0]!.done(ok);
    await flush();
    expect(h.w.status(k)).toBe(null);
  });

  it('a failed older write beside a newer one does not revert or change the state', async () => {
    const h = harness();
    const k = voteKey('b', 'c1');
    void h.write('c1', 'disagree', 'agree');
    void h.write('c1', 'agree', 'disagree');
    await flush();
    h.sent[0]!.done(no('refused'));
    await flush();
    expect(h.failures).toEqual([]);
    expect(h.w.status(k)).toBe('inFlight');
    h.sent[1]!.done(ok);
    await flush();
    expect(h.w.status(k)).toBe(null);
  });

  it('keeps a card whose newest write may still save, and reverts one that was refused', async () => {
    const h = harness();
    const k = voteKey('b', 'c1');
    void h.write('c1', 'agree', '');
    await flush();
    for (let i = 0; i <= RETRIES; i += 1) { h.sent[i]!.done({ ok: false, status: 503, error: 'down', signedOut: false }); await flush(); }
    expect(h.w.status(k)).toBe('kept');
    expect(h.w.pending(k)).toBeUndefined();
    expect(h.w.holds(k)).toBe(false);
    h.w.clear(k);
    expect(h.w.status(k)).toBe(null);
    const n = h.sent.length;
    void h.write('c1', 'disagree', 'agree');
    await flush();
    h.sent[n]!.done(no('refused'));
    await flush();
    expect(h.failures.at(-1)).toEqual({ card: 'c1', back: 'agree', error: 'refused' });
    expect(h.w.status(k)).toBe(null);
  });

  it('holds the card while a read arrives during inFlight', async () => {
    const h = harness();
    const k = voteKey('b', 'c1');
    void h.write('c1', 'agree', '');
    await flush();
    expect(h.w.status(k)).toBe('inFlight');
    expect(h.w.holds(k)).toBe(true);
    h.sent[0]!.done(ok);
    await flush();
    expect(h.w.holds(k)).toBe(false);
  });
});
