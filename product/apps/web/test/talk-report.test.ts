// Confirm the final outcome on the same board after Stop and on a later visit.

import { describe, expect, it } from 'vitest';

import { TalkControl, type TalkEnv, type TalkPieceOut, type TalkStatus } from '../src/lib/talk';
import { latestRecording, reportWords, summarize, type TalkPieceResult } from '../src/lib/talk-report';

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

const piece = (id: string, state: TalkPieceResult['state'], o: Partial<TalkPieceResult> = {}): TalkPieceResult => ({ id, state, start: new Date(Date.now() - 60_000).toISOString(), seconds: 12, kept: state !== 'processing', cards: [], ...o });

/** A page and a pretend server: `post` takes a piece as processing and answers 202 with its id; the test finishes it. */
function world(o: { post?: (n: number) => number | null; transcribes?: boolean } = {}) {
  let t = 0;
  let frame: ((t: number) => void) | null = null;
  const server = new Map<string, TalkPieceResult[]>();
  const timers: Array<{ fn: () => void; ms: number }> = [];
  let reads = 0;
  let posts = 0;
  const env: TalkEnv = {
    getUserMedia: async () => ({ getTracks: () => [Object.assign(new EventTarget(), { stop: () => undefined })] }) as unknown as MediaStream,
    newRecorder: () => new FakeRecorder() as unknown as MediaRecorder,
    meter: () => ({ peak: () => 40, close: () => undefined }),
    now: () => t,
    wall: () => Date.now(),
    frame: (fn) => { frame = fn; return 1; },
    cancelFrame: () => { frame = null; },
    hidden: () => false,
    post: async (p: TalkPieceOut, accepted) => {
      posts += 1;
      const got = o.post ? o.post(posts) : 202;
      if (got === 202) {
        const id = `p${posts}`;
        server.set(p.boardId, [...(server.get(p.boardId) ?? []), piece(id, 'processing', { start: new Date(p.wall).toISOString(), seconds: 0, kept: false, ...(p.take ? { take: p.take } : {}) })]);
        accepted?.(id);
      }
      return got;
    },
    status: async (boardId): Promise<TalkStatus> => { reads += 1; return { transcribes: o.transcribes ?? true, pieces: (server.get(boardId) ?? []).map((x) => ({ ...x })) }; },
    later: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    cancelLater: (id) => { const x = timers[id - 1]; if (x) x.fn = () => undefined; },
  };
  const talk = new TalkControl(env, () => undefined);
  const advance = (ms: number): void => { const end = t + ms; while (t < end) { t = Math.min(end, t + 50); const f = frame; frame = null; f?.(t); } };
  const settle = async (): Promise<void> => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
  const finish = (boardId: string, id: string, next: Partial<TalkPieceResult>): void => {
    server.set(boardId, (server.get(boardId) ?? []).map((x) => (x.id === id ? { ...x, ...next } : x)));
  };
  /** Runs the next scheduled poll. */
  const tick = async (): Promise<void> => { timers.splice(0).forEach((x) => x.fn()); await settle(); };
  return { talk, env, server, advance, settle, finish, tick, reads: () => reads, timers };
}

/** Starts, records `seconds`, stops. */
async function record(w: ReturnType<typeof world>, seconds: number, top = 'c1'): Promise<void> {
  await w.talk.start(true, top);
  w.advance(seconds * 1000);
  w.talk.stop('button');
  await w.settle();
}

describe('what a recording shows after Stop', () => {
  it('finishes after older results roll out of the server history', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    for (let i = 1; i <= 32; i += 1) {
      await record(w, 2);
      w.server.set('b1', w.server.get('b1')!.slice(-30));
      w.finish('b1', `p${i}`, { state: 'words', cards: ['c1'], kept: true });
      await w.tick();
      expect(w.talk.snapshot().report?.kind).toBe('words');
    }
    w.server.clear();
    await w.talk.refresh();
    expect(w.talk.snapshot().report).toBeNull();
  });

  it('keeps the in-flight piece when the queue fills and sends the next waiting piece once', async () => {
    const w = world();
    const sent: string[] = [];
    let release!: (status: number) => void;
    w.env.post = (p) => {
      sent.push(p.marks[0]![0]);
      return new Promise<number>(resolve => { release = resolve; });
    };
    w.talk.aim('b1', false, 'c1');
    for (let i = 1; i <= 21; i += 1) await record(w, 2, `c${i}`);
    expect(w.talk.queue).toHaveLength(20);
    expect(w.talk.queue[0]!.marks[0]![0]).toBe('c1');
    release(202);
    await w.settle();
    expect(sent).toEqual(['c1', 'c3']);
    expect(w.talk.queue[0]!.marks[0]![0]).toBe('c3');
  });

  it('is processing after the 202, not saved, until the server lists the words on cards (delayed, two cards)', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await w.settle();
    await w.talk.start(true, 'c1');
    w.advance(5000);
    w.talk.topChanged('c2');
    w.advance(5000);
    w.talk.stop('button');
    await w.settle();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'processing', cards: [] });
    expect(reportWords(w.talk.snapshot().report!, () => null).title).not.toMatch(/transcript saved on/i);
    // Still working: it asks again, and says the same.
    await w.tick();
    expect(w.talk.snapshot().report?.kind).toBe('processing');
    w.finish('b1', 'p1', { state: 'words', cards: ['c1', 'c2'], seconds: 10, kept: true });
    await w.tick();
    const r = w.talk.snapshot().report!;
    expect(r).toMatchObject({ kind: 'words', cards: ['c1', 'c2'] });
    expect(reportWords(r, (id) => (id === 'c1' ? 1 : 2)).title).toBe('Transcript saved on 2 cards');
    // Nothing is left to wait for: no more polls.
    expect(w.timers).toHaveLength(0);
  });

  it('says audio only with no transcriber, and the page knows before the recording', async () => {
    const w = world({ transcribes: false });
    w.talk.aim('b1', false, 'c1');
    await w.settle();
    expect(w.talk.snapshot().transcribes).toBe(false);
    await record(w, 5);
    w.finish('b1', 'p1', { state: 'audio', kept: true, seconds: 5 });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'audio', kept: true });
    expect(reportWords(w.talk.snapshot().report!, () => null).title).toBe('Audio saved without a comment');
  });

  it('says failed, and what was kept', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    w.finish('b1', 'p1', { state: 'failed', kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'failed', kept: true, lost: 1 });
    expect(reportWords(w.talk.snapshot().report!, () => null).text).toMatch(/audio is kept/i);
  });

  it('says silence, and that nothing was kept when it was silent', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    w.finish('b1', 'p1', { state: 'silent', kept: false });
    await w.tick();
    const r = w.talk.snapshot().report!;
    expect(r.kind).toBe('silent');
    expect(reportWords(r, () => null).text).toMatch(/nothing was kept/i);
  });

  it('says not sent while the upload fails, keeps the piece, sends it on retry, then follows it to the outcome', async () => {
    const w = world({ post: (n) => (n === 1 ? null : 202) });
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'unsent', lost: 1 });
    expect(w.talk.queue).toHaveLength(1);
    expect(w.server.get('b1')).toBeUndefined();
    w.talk.send(); // the "Send now" button
    await w.settle();
    expect(w.talk.queue).toHaveLength(0);
    expect(w.talk.snapshot().report?.kind).toBe('processing');
    w.finish('b1', 'p2', { state: 'words', cards: ['c1'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'words', cards: ['c1'] });
  });

  it('does not report an earlier transcript when the next recording is refused', async () => {
    const w = world({ post: n => n === 1 ? 202 : 413 });
    w.talk.aim('b1', false, 'c1');
    await record(w, 2);
    w.finish('b1', 'p1', { state: 'words', cards: ['c1'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report?.kind).toBe('words');
    await record(w, 2);
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'refused', cards: [], lost: 1, kept: false });
    const first = w.talk.snapshot().report!.key;
    await record(w, 2);
    expect(w.talk.snapshot().report!.key).not.toBe(first);
  });

  it('says refused when the server turns the piece away for good (no false success)', async () => {
    const w = world({ post: () => 413 });
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    expect(w.talk.queue).toHaveLength(0);
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'refused', lost: 1 });
  });

  it('reports a recording of several pieces by its last piece too: words in the early ones, the last still processing', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await w.talk.start(true, 'c1');
    w.advance(46_000); // one piece cut at 45 s
    w.talk.topChanged('c2');
    w.advance(4000);
    w.talk.stop('button');
    await w.settle();
    expect(w.server.get('b1')).toHaveLength(2);
    w.finish('b1', 'p1', { state: 'words', cards: ['c1'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report?.kind).toBe('processing'); // the final piece is not done
    w.finish('b1', 'p2', { state: 'words', cards: ['c2'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'words', cards: ['c1', 'c2'] });
  });

  it('still shows the outcome after a reload, and says nothing on another board', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    w.finish('b1', 'p1', { state: 'words', cards: ['c1'], kept: true });
    await w.tick();
    // A new page: a new control over the same server.
    const again = new TalkControl(w.env, () => undefined);
    again.aim('b1', false, 'c1');
    await w.settle();
    expect(again.snapshot().report).toMatchObject({ kind: 'words', cards: ['c1'] });
    again.aim('b2', false, 'x1');
    await w.settle();
    expect(again.snapshot().report).toBeNull();
    // The first control, aimed at the other board, shows nothing either, and back on b1 it shows the result.
    w.talk.aim('b2', false, 'x1');
    await w.settle();
    expect(w.talk.snapshot().report).toBeNull();
    w.talk.aim('b1', false, 'c1');
    await w.settle();
    expect(w.talk.snapshot().report?.kind).toBe('words');
  });

  it('does not show a result for pieces that are not on this board when a poll comes back after the board changed', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    w.talk.aim('b2', false, 'x1');
    await w.settle();
    w.finish('b1', 'p1', { state: 'words', cards: ['c1'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toBeNull();
  });

  it('keeps asking when the status read fails, and never says words', async () => {
    const w = world();
    const read = w.env.status!;
    let fail = true;
    w.env.status = async (b, h) => (fail ? null : read(b, h));
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    expect(w.talk.snapshot().report?.kind).toBe('processing');
    await w.tick();
    expect(w.talk.snapshot().report?.kind).toBe('processing');
    fail = false;
    w.finish('b1', 'p1', { state: 'words', cards: ['c1'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report?.kind).toBe('words');
  });
});

describe('two recordings close together', () => {
  it('reports the latest one: a silent second take does not borrow the first take\'s cards, live or after reload', async () => {
    const w = world();
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    w.finish('b1', 'p1', { state: 'words', cards: ['c1', 'c2'], kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'words', cards: ['c1', 'c2'] });
    await record(w, 5);
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'processing', cards: [] });
    w.finish('b1', 'p2', { state: 'silent', kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'silent', cards: [] });
    const again = new TalkControl(w.env, () => undefined);
    again.aim('b1', false, 'c1');
    await w.settle();
    expect(again.snapshot().report).toMatchObject({ kind: 'silent', cards: [] });
  });

  it('keeps the pieces of one take together, and an earlier refusal does not follow a new take', async () => {
    const w = world({ post: (n) => (n === 1 ? 413 : 202) });
    w.talk.aim('b1', false, 'c1');
    await record(w, 5);
    expect(w.talk.snapshot().report?.kind).toBe('refused');
    await w.talk.start(true, 'c1');
    w.advance(46_000);
    w.talk.stop('button');
    await w.settle();
    expect(w.server.get('b1')).toHaveLength(2);
    w.finish('b1', 'p2', { state: 'words', cards: ['c1'], kept: true });
    w.finish('b1', 'p3', { state: 'silent', kept: true });
    await w.tick();
    expect(w.talk.snapshot().report).toMatchObject({ kind: 'words', cards: ['c1'], lost: 0 });
  });
});

describe('the report from a list', () => {
  const at = (min: number, id: string, state: TalkPieceResult['state'], extra: Partial<TalkPieceResult> = {}): TalkPieceResult => piece(id, state, { start: new Date(Date.now() - min * 60_000).toISOString(), ...extra });

  it('takes the newest recording: pieces within two minutes of each other', () => {
    const list = [at(30, 'old', 'words', { cards: ['c9'] }), at(3, 'a', 'words', { cards: ['c1'] }), at(2.5, 'b', 'silent')];
    expect(latestRecording(list).map((x) => x.id)).toEqual(['a', 'b']);
    expect(summarize('b1', list, { unsent: 0, refused: 0, unseen: 0 })?.cards).toEqual(['c1']);
  });

  it('is nothing for an empty list and for a recording older than a day', () => {
    expect(summarize('b1', [], { unsent: 0, refused: 0, unseen: 0 })).toBeNull();
    expect(summarize('b1', [at(60 * 25, 'x', 'words', { cards: ['c1'] })], { unsent: 0, refused: 0, unseen: 0 })).toBeNull();
  });

  it('counts words from some pieces as words, with the pieces that failed counted', () => {
    const r = summarize('b1', [at(4, 'a', 'words', { cards: ['c1'] }), at(3.5, 'b', 'failed')], { unsent: 0, refused: 0, unseen: 0 })!;
    expect(r).toMatchObject({ kind: 'words', lost: 1 });
    expect(reportWords(r, () => 2).text).toContain('One part did not finish');
  });

  it('puts a piece the server accepted but has not listed as processing', () => {
    expect(summarize('b1', [], { unsent: 0, refused: 0, unseen: 1 })?.kind).toBe('processing');
  });
});
