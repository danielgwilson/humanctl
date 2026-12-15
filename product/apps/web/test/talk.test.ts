// Check recording boundaries in lib/talk.ts, including pauses after 15 s, the 45 s cap and card markers.
// Drop short pieces and keep up to 20 failed sends for retry. Pause for Results or a hidden page,
// resume on return and report microphone errors.

import { describe, expect, it } from 'vitest';

import { TalkControl, talkClock, type TalkEnv, type TalkPieceOut } from '../src/lib/talk';
import { syncTalk, type TalkOptions } from '../src/screens/use-talk';

class FakeRecorder extends EventTarget {
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm';
  start(): void { this.state = 'recording'; }
  stop(): void {
    this.state = 'inactive';
    const e = new Event('dataavailable') as Event & { data: Blob };
    e.data = new Blob([new Uint8Array(100)], { type: this.mimeType });
    this.dispatchEvent(e);
    this.dispatchEvent(new Event('stop'));
  }
}

function harness(o: { deny?: string; status?: (n: number, p: TalkPieceOut) => number | 'hidden' | null; oneRecorder?: boolean; late?: boolean; level?: (t: number) => number } = {}) {
  let t = 0;
  let pending: ((t: number) => void) | null = null;
  let hidden = false;
  const posted: TalkPieceOut[] = [];
  const events: string[] = [];
  const recorders: FakeRecorder[] = [];
  const tracks: EventTarget[] = [];
  const stoppedTracks: number[] = [];
  const arrivals: Array<() => void> = [];
  const env: TalkEnv = {
    getUserMedia: async () => {
      if (o.deny) throw Object.assign(new Error('no'), { name: o.deny });
      const track = Object.assign(new EventTarget(), { stop: () => { stoppedTracks.push(1); } });
      tracks.push(track);
      const stream = { getTracks: () => [track] } as unknown as MediaStream;
      if (o.late) await new Promise<void>((res) => { arrivals.push(res); });
      return stream;
    },
    newRecorder: () => {
      if (o.oneRecorder && recorders.some((r) => r.state === 'recording')) throw new Error('one at a time');
      const r = new FakeRecorder();
      recorders.push(r);
      return r as unknown as MediaRecorder;
    },
    meter: () => ({ peak: () => (o.level ? o.level(t) : 40), close: () => undefined }),
    now: () => t,
    wall: () => Date.UTC(2026, 11, 2, 20, 0) + t,
    frame: (fn) => { pending = fn; return 1; },
    cancelFrame: () => { pending = null; },
    post: async (p) => { posted.push(p); return o.status ? o.status(posted.length, p) : 202; },
    hidden: () => hidden,
  };
  const talk = new TalkControl(env, (e, p) => events.push(`${e}:${JSON.stringify(p)}`));
  talk.aim('b1', false);
  const advance = (ms: number): void => {
    const end = t + ms;
    while (t < end) { t = Math.min(end, t + 50); const fn = pending; pending = null; fn?.(t); }
  };
  const settle = async (): Promise<void> => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  return { talk, advance, settle, posted, events, recorders, tracks, stoppedTracks, arrive: () => { for (const f of arrivals.splice(0)) f(); }, setHidden: (h: boolean) => { hidden = h; } };
}

describe('the talk track', () => {
  it('cuts a piece at 45 s with the next already open, marking the top card at 0 and each new one on the clock', async () => {
    const h = harness();
    await h.talk.start(true, 'c1');
    expect(h.talk.snapshot()).toMatchObject({ on: true, clock: '0:00' });
    h.advance(10_000);
    h.talk.topChanged('c2');
    h.talk.topChanged('c2');
    h.advance(36_000);
    await h.settle();
    expect(h.recorders).toHaveLength(2);
    expect(h.posted).toHaveLength(1);
    expect(h.posted[0]).toMatchObject({ marks: [['c1', 0], ['c2', 10_000]], wall: Date.UTC(2026, 11, 2, 20, 0) });
    expect(h.posted[0]!.ms).toBeCloseTo(45_000, -2);
    expect(h.talk.snapshot().clock).toBe('0:46');
    h.talk.stop('button');
    await h.settle();
    expect(h.posted).toHaveLength(2);
    // The next piece starts with the card on top at its 0.
    expect(h.posted[1]!.marks).toEqual([['c2', 0]]);
    expect(h.events).toEqual(['talk_started:{"by_tap":true}', 'talk_stopped:{"why":"button","seconds":46,"pieces":2}']);
  });

  it('cuts at the first 0.4 s pause after 15 s once the meter has heard sound', async () => {
    const h = harness({ level: (t) => (t > 16_000 && t < 17_000 ? 2 : 40) });
    await h.talk.start(true, 'c1');
    h.advance(16_300);
    await h.settle();
    expect(h.posted).toHaveLength(0);
    h.advance(200);
    await h.settle();
    expect(h.posted).toHaveLength(1);
    expect(h.posted[0]!.ms).toBeGreaterThan(16_300);
    expect(h.posted[0]!.ms).toBeLessThan(16_600);
  });

  it('runs every piece to 45 s while the meter has heard nothing', async () => {
    const h = harness({ level: () => 0 });
    await h.talk.start(true, 'c1');
    h.advance(30_000);
    await h.settle();
    expect(h.posted).toHaveLength(0);
  });

  it('opens the next piece after the last stops where one recorder runs at a time', async () => {
    const h = harness({ oneRecorder: true });
    await h.talk.start(true, 'c1');
    h.advance(45_100);
    await h.settle();
    expect(h.posted).toHaveLength(1);
    expect(h.recorders).toHaveLength(2);
    expect(h.recorders[1]!.state).toBe('recording');
  });

  it('drops a piece under 0.4 s, keeps a failed send for the next, and drops a piece refused for good', async () => {
    const h = harness({ status: (n) => (n === 1 ? null : n === 2 ? 503 : n === 3 ? 202 : 415) });
    await h.talk.start(true, 'c1');
    h.advance(300);
    h.talk.stop('button');
    await h.settle();
    expect(h.posted).toHaveLength(0);
    await h.talk.start(true, 'c1');
    h.advance(2000);
    h.talk.stop('button');
    await h.settle();
    expect(h.talk.queue).toHaveLength(1); // offline: it waits
    h.talk.send();
    await h.settle();
    expect(h.talk.queue).toHaveLength(1); // 503: it waits
    h.talk.send();
    await h.settle();
    expect(h.talk.queue).toHaveLength(0); // 202
  });

  it('cuts the piece when only the board\'s hidden flag changes, each piece with its own flag', async () => {
    const h = harness();
    await h.talk.start(true, 'c1');
    h.advance(2_000);
    h.talk.aim('b1', true, 'c1');
    h.advance(2_000);
    h.talk.stop('button');
    await h.settle();
    expect(h.posted.map((p) => [p.boardId, p.hidden])).toEqual([['b1', false], ['b1', true]]);
    expect(h.posted[1]!.marks).toEqual([['c1', 0]]);
    expect(h.events.filter((e) => e.startsWith('talk_handoff'))).toHaveLength(0);
  });

  it('sends a piece refused because its board was hidden since again once, with the hidden flag', async () => {
    // The server refuses a piece on a hidden board that asked without ?hidden=1 (403, hidden: true).
    const h = harness({ status: (_n, p) => (p.hidden ? 202 : 'hidden') });
    await h.talk.start(true, 'c1');
    h.advance(2000);
    h.talk.stop('button');
    await h.settle();
    expect(h.posted.map((p) => [p.boardId, p.hidden])).toEqual([['b1', false], ['b1', true]]);
    expect(h.posted[1]!.marks).toEqual(h.posted[0]!.marks);
    expect(h.talk.queue).toHaveLength(0);
    expect(h.events.filter((e) => e.startsWith('talk_hidden_retry'))).toHaveLength(1);

    // Refused as hidden with the flag already on: dropped, with no second try.
    const g = harness({ status: () => 'hidden' });
    g.talk.aim('b1', true);
    await g.talk.start(true, 'c1');
    g.advance(2000);
    g.talk.stop('button');
    await g.settle();
    expect(g.posted).toHaveLength(1);
    expect(g.talk.queue).toHaveLength(0);
  });

  it('keeps at most 20 pieces waiting, the oldest dropped', async () => {
    const h = harness({ status: () => null });
    for (let i = 0; i < 23; i += 1) {
      await h.talk.start(true, `c${i}`);
      h.advance(1000);
      h.talk.stop('button');
      await h.settle();
    }
    expect(h.talk.queue).toHaveLength(20);
    expect(h.talk.queue[0]!.marks).toEqual([['c3', 0]]);
  });

  it('stops behind Results and a hidden page and starts again after, and stops when the system ends the track', async () => {
    const h = harness();
    await h.talk.start(true, 'c1');
    h.talk.covered(true, 'c1');
    expect(h.talk.snapshot().on).toBe(false);
    h.talk.covered(false, 'c4');
    await h.settle();
    expect(h.talk.snapshot().on).toBe(true);
    h.talk.visibility(true, 'c4');
    expect(h.talk.snapshot().on).toBe(false);
    h.talk.visibility(false, 'c4');
    await h.settle();
    expect(h.talk.snapshot().on).toBe(true);
    h.tracks.at(-1)!.dispatchEvent(new Event('ended'));
    expect(h.talk.snapshot().on).toBe(false);
    expect(h.events.filter((e) => e.startsWith('talk_stopped')).map((e) => JSON.parse(e.slice(13)).why)).toEqual(['results', 'hidden', 'ended']);
  });

  it.each([
    ['Results', 'page'],
    ['page', 'Results'],
  ])('waits for both pauses to end when %s clears before %s', async (first, last) => {
    const h = harness();
    const change = (why: string, paused: boolean, card: string): void => {
      if (why === 'Results') h.talk.covered(paused, card);
      else { h.setHidden(paused); h.talk.visibility(paused, card); }
    };
    await h.talk.start(true, 'c1');
    h.advance(1000);
    change(last, true, 'c1');
    change(first, true, 'c1');
    expect(h.stoppedTracks).toHaveLength(1);
    change(first, false, 'c2');
    change(first, false, 'c2');
    await h.settle();
    expect(h.talk.snapshot()).toMatchObject({ state: 'paused', on: false });
    expect(h.tracks).toHaveLength(1); // No new microphone request behind the remaining pause.
    change(last, false, 'c3');
    change(last, false, 'c3');
    await h.settle();
    expect(h.tracks).toHaveLength(2);
    expect(h.talk.snapshot().on).toBe(true);
    h.advance(1000);
    h.talk.toggle('c3');
    await h.settle();
    expect(h.posted.map((p) => p.marks)).toEqual([[['c1', 0]], [['c3', 0]]]);
  });

  it('closes late grants and waits if a second pause interrupts a resume', async () => {
    const h = harness({ late: true });
    const first = h.talk.start(true, 'c1');
    h.talk.covered(true, 'c1');
    h.talk.visibility(true, 'c1');
    h.arrive();
    await first;
    expect(h.stoppedTracks).toHaveLength(1);
    h.talk.visibility(false, 'c1');
    expect(h.tracks).toHaveLength(1);
    h.talk.covered(false, 'c1');
    expect(h.talk.snapshot().state).toBe('starting');
    h.talk.visibility(true, 'c1');
    h.talk.covered(true, 'c1');
    h.talk.covered(false, 'c1');
    h.arrive();
    await h.settle();
    expect(h.stoppedTracks).toHaveLength(2);
    expect(h.recorders).toHaveLength(0);
    h.talk.visibility(false, 'c2');
    h.arrive();
    await h.settle();
    expect(h.recorders).toHaveLength(1);
    expect(h.talk.snapshot().on).toBe(true);
  });

  it.each(['button', 'left', 'pagehide'])('cancels a paused recording on %s until a fresh tap', async (why) => {
    const h = harness();
    await h.talk.start(true, 'c1');
    h.talk.covered(true, 'c1');
    h.talk.visibility(true, 'c1');
    if (why === 'button') h.talk.toggle('c1');
    else h.talk.stop(why);
    h.talk.visibility(false, 'c1');
    h.talk.covered(false, 'c1');
    await h.settle();
    expect(h.tracks).toHaveLength(1);
    expect(h.talk.snapshot().state).toBe('idle');
    h.talk.toggle('c2');
    await h.settle();
    expect(h.talk.snapshot().on).toBe(true);
  });

  it('ignores a stale start while covered or already hidden, even before visibilitychange', async () => {
    const h = harness();
    h.talk.covered(true, 'c1');
    h.talk.toggle('c1');
    h.talk.covered(false, 'c1');
    h.setHidden(true);
    h.talk.toggle('c1');
    h.setHidden(false);
    h.talk.visibility(false, 'c1');
    await h.settle();
    expect(h.tracks).toHaveLength(0);
    expect(h.talk.snapshot().state).toBe('idle');
  });

  it("keeps the board's hidden flag on every piece, across a start again after Results", async () => {
    const h = harness();
    h.talk.aim('b1', true);
    h.talk.toggle('c1');
    await h.settle();
    h.advance(46_000);
    h.talk.covered(true, 'c2');
    h.talk.covered(false, 'c2');
    await h.settle();
    h.advance(2_000);
    h.talk.toggle('c2');
    await h.settle();
    expect(h.posted.length).toBeGreaterThanOrEqual(3);
    expect(h.posted.map((p) => p.hidden)).toEqual(h.posted.map(() => true));
    // A recording a later tap starts on a board that is not hidden asks without the flag.
    h.talk.aim('b2', false);
    h.talk.toggle('c3');
    await h.settle();
    h.advance(2_000);
    h.talk.toggle('c3');
    await h.settle();
    expect(h.posted.at(-1)!.hidden).toBe(false);
  });

  it('does not start again on return once the board is left, whatever order the stops come in', async () => {
    const h = harness();
    await h.talk.start(true, 'c1');
    h.talk.covered(true, 'c1');
    h.talk.stop('left');
    h.talk.covered(false, 'c1');
    await h.settle();
    expect(h.talk.snapshot().on).toBe(false);
    await h.talk.start(true, 'c1');
    h.talk.visibility(true, 'c1');
    h.talk.stop('left');
    h.talk.visibility(false, 'c1');
    await h.settle();
    expect(h.talk.snapshot().on).toBe(false);
  });

  it("keeps recording across boards and sends each piece to the board where it started", async () => {
    for (const oneRecorder of [false, true]) {
      const h = harness({ oneRecorder });
      h.talk.aim('first', false);
      h.talk.toggle('a1');
      await h.settle();
      h.advance(3_000);
      h.talk.topChanged('a2');
      h.advance(2_000);
      // The next board is hidden but currently visible, with b1 on top.
      h.talk.aim('second', true, 'b1');
      await h.settle();
      expect(h.talk.snapshot().on).toBe(true);
      h.advance(2_000);
      h.talk.topChanged('b2');
      h.advance(1_000);
      h.talk.toggle('b2');
      await h.settle();
      expect(h.posted.map((p) => [p.boardId, p.hidden, p.marks.map((m) => m[0])])).toEqual([
        ['first', false, ['a1', 'a2']],
        ['second', true, ['b1', 'b2']],
      ]);
      expect(h.events.filter((e) => e.startsWith('talk_handoff'))).toHaveLength(1);
      expect(h.events.filter((e) => e.startsWith('talk_stopped')).map((e) => JSON.parse(e.slice(13)).why)).toEqual(['button']);
    }
  });

  it('aims without cutting when the board is the same, and does not start before it has a board', async () => {
    const h = harness();
    h.talk.toggle('c1');
    await h.settle();
    h.talk.aim('b1', false, 'c1');
    h.advance(2_000);
    h.talk.toggle('c1');
    await h.settle();
    expect(h.posted).toHaveLength(1);
    const none = harness();
    none.talk.aim('', false);
    none.talk.toggle('c1');
    await none.settle();
    expect(none.talk.snapshot().on).toBe(false);
  });

  it('says Mic blocked or No mic when a tap could not start it', async () => {
    const a = harness({ deny: 'NotAllowedError' });
    await a.talk.start(true, 'c1');
    expect(a.talk.snapshot()).toMatchObject({ on: false, message: 'Mic blocked' });
    const b = harness({ deny: 'NotFoundError' });
    await b.talk.start(true, 'c1');
    expect(b.talk.snapshot().message).toBe('No mic');
    const c = harness({ deny: 'NotFoundError' });
    await c.talk.start(false, 'c1');
    expect(c.talk.snapshot().message).toBe('');
  });

  it.each([
    ['b1', 'c2'],
    ['b2', 'c3'],
    ['b1', ''],
  ])('starts on the current card after a late grant (%s, %s)', async (board, card) => {
    const h = harness({ late: true });
    const first = h.talk.start(true, 'c1');
    if (board === 'b1') h.talk.topChanged(card);
    else h.talk.aim(board, true, card);
    h.arrive();
    await first;
    h.advance(1000);
    h.talk.stop('button');
    await h.settle();
    expect(h.posted).toMatchObject([{ boardId: board, hidden: board === 'b2', marks: card ? [[card, 0]] : [] }]);
  });

  it('a stop while the microphone is still opening leaves no stream and no open mic', async () => {
    const h = harness({ late: true });
    const started = h.talk.start(true, 'c1');
    expect(h.talk.snapshot().state).toBe('starting');
    h.talk.stop('left');
    expect(h.talk.snapshot().state).toBe('idle');
    h.arrive();
    await started;
    expect(h.talk.snapshot()).toMatchObject({ state: 'idle', on: false });
    expect(h.stoppedTracks).toHaveLength(1);
    expect(h.recorders).toHaveLength(0);
    expect(h.events).toEqual([]);
  });

  it('a tap while starting stops it, and a start after that opens a fresh microphone', async () => {
    const h = harness({ late: true });
    const first = h.talk.start(true, 'c1');
    h.talk.toggle('c1');
    expect(h.talk.snapshot().state).toBe('idle');
    h.arrive();
    await first;
    expect(h.talk.snapshot().on).toBe(false);
    expect(h.recorders).toHaveLength(0);
    const second = h.talk.start(true, 'c1');
    h.arrive();
    await second;
    expect(h.talk.snapshot().state).toBe('on');
    expect(h.recorders).toHaveLength(1);
  });

  it('a stop while a resume after Results is opening the microphone is not undone', async () => {
    const h = harness({ late: true });
    const first = h.talk.start(true, 'c1');
    h.arrive();
    await first;
    h.talk.covered(true, 'c1');
    expect(h.talk.snapshot().state).toBe('paused');
    h.talk.covered(false, 'c1');
    expect(h.talk.snapshot().state).toBe('starting');
    h.talk.stop('left');
    h.arrive();
    await h.settle();
    expect(h.talk.snapshot()).toMatchObject({ state: 'idle', on: false });
    expect(h.recorders).toHaveLength(1);
    h.talk.covered(false, 'c1');
    await h.settle();
    expect(h.talk.snapshot().state).toBe('idle');
  });

  it('writes the clock as m:ss', () => {
    expect([talkClock(0), talkClock(59_999), talkClock(61_000), talkClock(600_000)]).toEqual(['0:00', '0:59', '1:01', '10:00']);
  });
});

describe('Talk while changing board views', () => {
  const board: TalkOptions = { boardId: 'b1', topCard: 'c1', ready: true, hidden: false, grid: false, ended: false, cover: null, away: false };
  const loading = { ...board, boardId: 'b2', topCard: '', ready: false };
  const next = { ...board, boardId: 'b2', topCard: 'c3', hidden: true };

  it.each(['on', 'starting', 'paused'])('ends a recording that was %s when switching to All cards', async (state) => {
    const h = harness({ late: true });
    const started = h.talk.start(true, 'c1');
    if (state !== 'starting') { h.arrive(); await started; }
    if (state === 'paused') syncTalk(h.talk, { ...board, cover: 'results' });
    expect(h.talk.snapshot().state).toBe(state);
    syncTalk(h.talk, { ...board, grid: true });
    h.arrive();
    await started;
    expect(h.stoppedTracks).toHaveLength(1);
    expect(h.talk.snapshot().state).toBe('idle');
    h.talk.toggle('c1'); // A queued tap must not start on the grid.
    syncTalk(h.talk, board);
    expect(h.tracks).toHaveLength(1);
    h.talk.toggle('c1');
    h.arrive();
    await h.settle();
    expect(h.talk.snapshot().on).toBe(true);
  });

  it('resumes only when the last overlay closes and the page is visible', async () => {
    const h = harness();
    await h.talk.start(true, 'c1');
    syncTalk(h.talk, { ...board, cover: 'drawer' });
    h.talk.visibility(true, 'c1');
    syncTalk(h.talk, { ...board, cover: 'viewer' });
    h.talk.visibility(false, 'c1');
    syncTalk(h.talk, { ...board, cover: 'pin' });
    expect(h.tracks).toHaveLength(1);
    expect(h.talk.snapshot().state).toBe('paused');
    syncTalk(h.talk, board);
    await h.settle();
    expect(h.talk.snapshot().on).toBe(true);
  });

  it('keeps an active run through loading and stops on a failed handoff', async () => {
    const h = harness();
    await h.talk.start(true, 'c1');
    h.advance(1000);
    syncTalk(h.talk, loading);
    expect(h.talk.snapshot().on).toBe(true);
    syncTalk(h.talk, next);
    h.advance(1000);
    syncTalk(h.talk, { ...loading, boardId: 'b3', away: true });
    syncTalk(h.talk, next);
    await h.settle();
    expect(h.talk.snapshot().state).toBe('idle');
    expect(h.tracks).toHaveLength(1);
    expect(h.posted).toMatchObject([
      { boardId: 'b1', hidden: false, marks: [['c1', 0]] },
      { boardId: 'b2', hidden: true, marks: [['c3', 0]] },
    ]);
  });

  it('waits to open a microphone during a handoff until the destination is ready', async () => {
    const h = harness({ late: true });
    const started = h.talk.start(true, 'c1');
    syncTalk(h.talk, loading);
    h.arrive();
    await started;
    expect(h.recorders).toHaveLength(0);
    expect(h.stoppedTracks).toHaveLength(1);
    syncTalk(h.talk, next);
    h.arrive();
    await h.settle();
    h.advance(1000);
    h.talk.stop('button');
    expect(h.posted).toMatchObject([{ boardId: 'b2', hidden: true, marks: [['c3', 0]] }]);
  });
});
