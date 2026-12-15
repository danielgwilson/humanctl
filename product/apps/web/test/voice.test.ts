// Use a fake recorder and clock to test lib/voice.ts. Release a hold to send, continue hands-free
// on a short or interrupted hold, slide left 80 px to cancel or start hands-free with a key.
// Keep the note as Ready to send at the time limit or when the page hides. Report mic errors.

import { describe, expect, it, vi } from 'vitest';

import { meterPeaks, transition, VoiceRecorderControl, type RecorderEnv, type VoiceState } from '../src/lib/voice';
import { voiceOutcome, voiceUrl } from '../src/screens/use-voice';
import { clipUrl } from '../src/lib/voice-player';

class FakeRecorder extends EventTarget {
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  start(): void { this.state = 'recording'; }
  stop(): void {
    this.state = 'inactive';
    const e = new Event('dataavailable') as Event & { data: Blob };
    e.data = new Blob([new Uint8Array(500)], { type: this.mimeType });
    this.dispatchEvent(e);
    this.dispatchEvent(new Event('stop'));
  }
}

class DelayedRecorder extends FakeRecorder {
  stops = 0;
  override stop(): void { this.state = 'inactive'; this.stops += 1; }
  finish(): void { super.stop(); }
}

function harness(o: { deny?: string; recorder?: FakeRecorder; confirm?: () => Promise<boolean>; get?: RecorderEnv['getUserMedia'] } = {}) {
  let t = 0;
  let pending: ((t: number) => void) | null = null;
  const stopped: string[] = [];
  const sent: Array<{ size: number; type: string; seconds: number; peaks: string }> = [];
  const lines: string[] = [];
  const events: string[] = [];
  const env: RecorderEnv = {
    getUserMedia: o.get ?? (async () => {
      if (o.deny) throw Object.assign(new Error('no'), { name: o.deny });
      return { getTracks: () => [{ stop: () => stopped.push('track') }] } as unknown as MediaStream;
    }),
    newRecorder: () => (o.recorder ?? new FakeRecorder()) as unknown as MediaRecorder,
    meter: () => ({ level: () => 0.25, close: () => stopped.push('meter') }),
    now: () => t,
    frame: (fn) => { pending = fn; return 1; },
    cancelFrame: () => { pending = null; },
  };
  const rec = new VoiceRecorderControl(env, {
    confirm: o.confirm,
    send: (blob, seconds, peaks) => sent.push({ size: blob.size, type: blob.type, seconds, peaks }),
    notify: (line) => lines.push(line),
    track: (e, p) => events.push(`${e}:${JSON.stringify(p ?? {})}`),
  });
  /** Moves the clock on by ms, running the animation frame at 70 ms steps as the browser would. */
  const advance = (ms: number): void => {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + 70);
      const fn = pending;
      pending = null;
      fn?.(t);
    }
  };
  return { rec, advance, sent, lines, events, stopped, at: () => t };
}

describe('the voice recorder', () => {
  it('records under a held finger and sends on release, stopping every track', async () => {
    const h = harness();
    await h.rec.down(300);
    expect(h.rec.snapshot().state).toBe('hold');
    h.advance(2100);
    expect(h.rec.snapshot().seconds).toBeGreaterThanOrEqual(2);
    expect(h.rec.snapshot().levels.length).toBeGreaterThan(20);
    h.rec.up(false);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ size: 500, type: 'audio/webm;codecs=opus' });
    expect(h.sent[0]!.seconds).toBeCloseTo(2.1, 1);
    expect(h.sent[0]!.peaks).toHaveLength(48);
    expect(h.rec.snapshot().state).toBe('');
    expect(h.stopped).toEqual(['track', 'meter']);
    expect(h.events).toEqual(['voice_started:{"mode":"hold"}']);
  });

  it('stays on hands-free after a release in the first 0.6 s, or a hold the system took', async () => {
    for (const taken of [false, true]) {
      const h = harness();
      await h.rec.down(300);
      h.advance(taken ? 2000 : 300);
      h.rec.up(taken);
      expect(h.rec.snapshot().state).toBe('lock');
      expect(h.sent).toHaveLength(0);
      h.advance(1000);
      h.rec.sendNow();
      expect(h.sent).toHaveLength(1);
    }
  });

  it('shows Release to cancel past 80 px left, and letting go there deletes it', async () => {
    const h = harness();
    await h.rec.down(300);
    h.advance(1500);
    h.rec.move(230);
    expect(h.rec.snapshot().cancel).toBe(false);
    h.rec.move(210);
    expect(h.rec.snapshot().cancel).toBe(true);
    h.rec.up(false);
    expect(h.sent).toHaveLength(0);
    expect(h.rec.snapshot().state).toBe('');
  });

  it('records hands-free from a key, and the bin deletes it', async () => {
    const h = harness();
    await h.rec.press();
    expect(h.rec.snapshot().state).toBe('lock');
    expect(h.events).toEqual(['voice_started:{"mode":"tap"}']);
    h.advance(800);
    h.rec.drop();
    expect(h.rec.snapshot().state).toBe('');
    expect(h.sent).toHaveLength(0);
  });

  it('stops at 300 s and waits as Ready to send; Send then sends it', async () => {
    const h = harness();
    await h.rec.press();
    h.advance(301_000);
    expect(h.rec.snapshot()).toMatchObject({ state: 'kept' });
    expect(h.sent).toHaveLength(0);
    h.rec.sendNow();
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]!.seconds).toBeGreaterThanOrEqual(300);
  });

  it('keeps a recording when the page hides, and drops one still arming', async () => {
    const h = harness();
    await h.rec.press();
    h.advance(1000);
    h.rec.hidden();
    expect(h.rec.snapshot().state).toBe('kept');
    const g = harness();
    const arming = g.rec.down(0);
    expect(g.rec.snapshot().state).toBe('arm');
    g.rec.hidden();
    await arming;
    expect(g.rec.snapshot().state).toBe('');
  });

  it.each(['hold', 'send', 'delete', 'leave'])('releases immediately and respects departure during delayed %s', async (why) => {
    const recorder = new DelayedRecorder();
    const h = harness({ recorder });
    if (why === 'hold') await h.rec.down(300);
    else await h.rec.press();
    h.advance(1200);
    if (why === 'hold') h.rec.up(false);
    if (why === 'delete') h.rec.drop();
    if (why === 'send') h.rec.sendNow();
    if (why === 'leave') h.rec.hidden();
    expect(h.stopped).toEqual(['track', 'meter']);
    h.rec.hidden();
    h.rec.hidden();
    h.advance(5000);
    recorder.finish();
    recorder.finish();
    expect(recorder.stops).toBe(1);
    expect(h.stopped).toEqual(['track', 'meter']);
    expect(h.sent).toEqual([]);
    if (why === 'delete') expect(h.rec.active).toBe(false);
    else {
      expect(h.rec.snapshot()).toMatchObject({ state: 'kept', seconds: 1.2 });
      h.rec.sendNow();
      h.rec.sendNow();
      expect(h.sent).toMatchObject([{ size: 500, seconds: 1.2 }]);
    }
  });

  it.each(['lift', 'lost pointer', 'slide', 'leave'])('cancels a late permission on %s without affecting a new stream', async (why) => {
    let resolve!: (stream: MediaStream) => void;
    const late = new Promise<MediaStream>((r) => { resolve = r; });
    const stopped: string[] = [];
    const stream = (name: string) => ({ getTracks: () => [1, 2].map((n) => ({ stop: () => stopped.push(name + n) })) }) as unknown as MediaStream;
    let first = true;
    const h = harness({ get: async () => { if (!first) return stream('new'); first = false; return late; } });
    const opening = h.rec.down(300);
    if (why === 'lift') { h.advance(600); h.rec.up(false); }
    if (why === 'lost pointer') h.rec.up(true);
    if (why === 'slide') h.rec.move(210);
    if (why === 'leave') h.rec.hidden();
    expect(h.rec.active).toBe(false);
    await h.rec.press();
    resolve(stream('old'));
    await opening;
    expect(stopped).toEqual(['old1', 'old2']);
    expect(h.rec.snapshot().state).toBe('lock');
    h.rec.hidden();
    expect(stopped).toEqual(['old1', 'old2', 'new1', 'new2']);
    expect(h.sent).toEqual([]);
  });

  it('does not request permission after a canceled check', async () => {
    let allow!: (ok: boolean) => void;
    const h = harness({ confirm: () => new Promise((r) => { allow = r; }) });
    const opening = h.rec.press();
    h.rec.hidden();
    allow(true);
    await opening;
    expect(h.stopped).toEqual([]);
    expect(h.rec.active).toBe(false);
    expect(h.events).toEqual([]);
  });

  it('disables and then releases every track during a check after a long permission prompt', async () => {
    let calls = 0;
    let finish!: (ok: boolean) => void;
    const track = { enabled: true, stopped: false, stop() { this.stopped = true; } };
    const h = harness({
      confirm: async () => ++calls === 1 || new Promise((r) => { finish = r; }),
      get: async () => { h.advance(700); return { getTracks: () => [track] } as unknown as MediaStream; },
    });
    const opening = h.rec.press();
    await expect.poll(() => calls).toBe(2);
    expect(track.enabled).toBe(false);
    h.rec.hidden();
    expect(track.stopped).toBe(true);
    finish(true);
    await opening;
    expect(track.enabled).toBe(false);
    expect(h.rec.active).toBe(false);
    expect(h.events).toEqual([]);
  });

  it.each([false, true])('a late final event keeps every delivered byte and cancels Send, earlier chunk %s', async (available) => {
    vi.useFakeTimers();
    try {
      const recorder = new DelayedRecorder();
      const h = harness({ recorder });
      await h.rec.press();
      if (available) recorder.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['piece']) }));
      h.rec.sendNow();
      expect(h.stopped).toEqual(['track', 'meter']);
      vi.advanceTimersByTime(5000);
      expect(h.rec.waiting).toBe(true);
      expect(h.rec.hasAudio).toBe(available);
      h.rec.sendNow();
      expect(h.sent).toEqual([]);
      recorder.finish();
      expect(h.rec.waiting).toBe(false);
      expect(h.sent).toEqual([]);
      expect(h.rec.snapshot().state).toBe('kept');
      h.rec.sendNow();
      expect(h.sent).toMatchObject([{ size: available ? 505 : 500 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a recorder error with final events queued releases before the last bytes and cannot send', async () => {
    const recorder = new DelayedRecorder();
    const h = harness({ recorder });
    await h.rec.press();
    h.rec.sendNow();
    recorder.dispatchEvent(new Event('error'));
    expect(h.stopped).toEqual(['track', 'meter']);
    recorder.finish();
    expect(h.rec.snapshot().state).toBe('kept');
    expect(h.rec.interrupted).toBe(true);
    expect(h.sent).toEqual([]);
    h.rec.drop();
    expect(h.rec.interrupted).toBe(false);
  });

  it('releases a fast permission grant on a changed account before recording', async () => {
    let checks = 0;
    const h = harness({ confirm: async () => ++checks === 1 });
    await h.rec.press();
    expect(checks).toBe(2);
    expect(h.stopped).toEqual(['track']);
    expect(h.rec.active).toBe(false);
    expect(h.events).toEqual([]);
  });

  it('keeps a nonempty fragment if stopping fails', async () => {
    const recorder = new FakeRecorder();
    recorder.stop = () => { throw new Error('stop failed'); };
    const h = harness({ recorder });
    await h.rec.press();
    const chunk = Object.assign(new Event('dataavailable'), { data: new Blob(['partial']) });
    recorder.dispatchEvent(chunk);
    h.rec.sendNow();
    expect(h.stopped).toEqual(['track', 'meter']);
    expect(h.sent).toEqual([]);
    expect(h.rec.waiting).toBe(true);
    h.rec.finishWaiting(h.rec.snapshot());
    expect(h.rec.snapshot().state).toBe('kept');
  });

  it('a late denial belongs to the old visit', async () => {
    const h = harness({ deny: 'NotAllowedError' });
    const opening = h.rec.down(300);
    h.rec.hidden();
    await opening;
    expect(h.lines).toEqual([]);
  });

  it('releases the stream if recorder startup throws', async () => {
    const recorder = new FakeRecorder();
    recorder.start = () => { throw new Error('device lost'); };
    const h = harness({ recorder });
    await h.rec.press();
    expect(h.rec.active).toBe(false);
    expect(h.stopped).toEqual(['track']);
    expect(h.lines).toHaveLength(1);
  });

  it.each([0, 599])('a long press with only %i ms recorded keeps a short clip, excluding stop delay', async (ms) => {
    const recorder = new DelayedRecorder();
    const h = harness({ recorder });
    const started = h.rec.down(300);
    h.advance(700);
    await started;
    h.advance(ms);
    h.rec.up(false);
    h.advance(800);
    recorder.finish();
    expect(h.rec.snapshot()).toMatchObject({ state: 'kept', seconds: ms / 1000 });
    expect(h.sent).toEqual([]);
  });

  it.each(['throw', 'no events', 'empty stop'])('an explicit Stop waiting frees the recorder after %s', async (why) => {
    vi.useFakeTimers();
    try {
      const recorder = new DelayedRecorder();
      if (why === 'throw') recorder.stop = () => { throw new Error('stop failed'); };
      const h = harness({ recorder });
      await h.rec.press();
      h.rec.sendNow();
      if (why === 'empty stop') recorder.dispatchEvent(new Event('stop'));
      vi.advanceTimersByTime(5000);
      expect(h.stopped).toEqual(['track', 'meter']);
      expect(h.rec.waiting).toBe(true);
      expect(h.rec.hasAudio).toBe(false);
      h.rec.finishWaiting(h.rec.snapshot());
      recorder.finish();
      expect(h.rec.active).toBe(false);
      await h.rec.press();
      expect(h.rec.snapshot().state).toBe('lock');
      h.rec.drop();
      expect(h.sent).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])('a late chunk wins over an earlier waiting choice, empty stop %s', async (ended) => {
    vi.useFakeTimers();
    try {
      const recorder = new DelayedRecorder();
      const h = harness({ recorder });
      await h.rec.press();
      h.rec.sendNow();
      if (ended) recorder.dispatchEvent(new Event('stop'));
      vi.advanceTimersByTime(5000);
      const previous = h.rec.snapshot();
      recorder.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['late']) }));
      h.rec.finishWaiting(previous);
      expect(h.sent).toEqual([]);
      expect(h.rec.active).toBe(true);
      if (!ended) h.rec.finishWaiting(h.rec.snapshot());
      expect(h.rec.snapshot().state).toBe('kept');
      h.rec.sendNow();
      expect(h.sent).toMatchObject([{ size: 4 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why when the microphone is blocked or missing', async () => {
    const a = harness({ deny: 'NotAllowedError' });
    await a.rec.down(0);
    expect(a.lines).toEqual(['The microphone is blocked for this site. Allow it in the browser settings to send voice notes.']);
    expect(a.rec.snapshot().state).toBe('');
    const b = harness({ deny: 'NotFoundError' });
    await b.rec.down(0);
    expect(b.lines).toEqual(['No microphone was found.']);
  });

  it('takes a note that failed to send back as Ready to send', () => {
    const h = harness();
    h.rec.keep(new Blob([new Uint8Array(9)]), 4.2, 'abc');
    expect(h.rec.snapshot()).toMatchObject({ state: 'kept', seconds: 4.2 });
    h.rec.sendNow();
    expect(h.sent).toEqual([{ size: 9, type: '', seconds: 4.2, peaks: 'abc' }]);
  });

  it("draws the meter's samples as 48 bars from 0 to v, the loudest v", () => {
    const p = meterPeaks([0, 0.1, 0.4, 0.9, 0.2]);
    expect(p).toHaveLength(48);
    expect(p).toMatch(/^[0-9a-v]+$/);
    expect(p).toContain('v');
    expect(meterPeaks([])).toBe('');
  });
});

describe('where a voice reply goes', () => {
  const voice = { id: 'abcdef0123456789abcdef01' };
  const receipt = { ok: true, voice, reply: { replyId: 'made-it', voice } };

  it('recognizes the stored reply and the explicit silence refusal', () => {
    expect(voiceOutcome(200, receipt)).toBe('sent');
    expect(voiceOutcome(422, { ok: false, error: 'nothing was recorded' })).toBe('empty');
  });

  it('keeps a recording when the response is missing, malformed or contradictory', () => {
    for (const status of [0, 200, 422, 503]) expect(voiceOutcome(status, null)).toBe('uncertain');
    expect(voiceOutcome(503, receipt)).toBe('uncertain');
    expect(voiceOutcome(422, receipt)).toBe('uncertain');
    expect(voiceOutcome(200, { ok: true })).toBe('uncertain');
    expect(voiceOutcome(200, { ...receipt, ok: false })).toBe('uncertain');
    expect(voiceOutcome(200, { ...receipt, voice: { id: 'other' } })).toBe('uncertain');
  });

  it('names the kind and asks with ?hidden=1 when hidden things showed as it began', () => {
    const p = { host: 'mac', workspace: 'kiln', id: 'p 1', kind: 'post' as const };
    expect(voiceUrl(p, false)).toBe('/api/posts/mac/kiln/p%201/voice');
    expect(voiceUrl(p, true)).toBe('/api/posts/mac/kiln/p%201/voice?hidden=1');
    expect(voiceUrl({ ...p, kind: 'note' }, true)).toBe('/api/posts/mac/kiln/p%201/voice?kind=note&hidden=1');
  });
});

describe('where a clip plays from', () => {
  it('asks with ?hidden=1 while hidden things show', () => {
    expect(clipUrl('51dbfe0a812d47636810e979')).toBe('/api/voice/51dbfe0a812d47636810e979');
    expect(clipUrl('51dbfe0a812d47636810e979', true)).toBe('/api/voice/51dbfe0a812d47636810e979?hidden=1');
  });
});

describe('the recorder state machine', () => {
  const note = new Blob([new Uint8Array(10)]);

  it('transition is pure: a cap during a hold stops once, and a later release changes nothing', () => {
    let st: VoiceState = transition(transition({ s: 'idle' }, { t: 'down' }), { t: 'opened' });
    expect(st).toEqual({ s: 'hold' });
    st = transition(st, { t: 'stop', after: 'keep' });
    expect(st).toEqual({ s: 'stopping', after: 'keep', from: 'hold' });
    expect(transition(st, { t: 'up', taken: false, short: false, cancel: false })).toBe(st);
  });

  it('a drop after a send keeps the send, and the first stop decides', () => {
    const st = transition({ s: 'lock' }, { t: 'stop', after: 'send' });
    expect(transition(st, { t: 'drop' })).toBe(st);
    expect(transition(st, { t: 'stop', after: 'keep' })).toBe(st);
    expect(transition(st, { t: 'recorded', blob: note, peaks: '' })).toEqual({ s: 'idle' });
    expect(transition({ s: 'stopping', after: 'keep', from: 'lock' }, { t: 'recorded', blob: note, peaks: 'p' })).toEqual({ s: 'kept', blob: note, peaks: 'p' });
    expect(transition({ s: 'lock' }, { t: 'recorded', blob: note, peaks: 'p' }).s).toBe('kept');
  });

  it('a release while arming goes hands-free once the mic opens', () => {
    let st = transition({ s: 'idle' }, { t: 'down' });
    st = transition(st, { t: 'up', taken: false, short: false, cancel: false });
    expect(transition(st, { t: 'opened' })).toEqual({ s: 'lock' });
  });

  it('through the control: a drop right after a send does not stop the note being sent', async () => {
    const h = harness();
    await h.rec.press();
    h.advance(1000);
    h.rec.sendNow();
    h.rec.drop();
    expect(h.sent).toHaveLength(1);
  });

  it('through the control: the cap during a hold keeps the note and the release after it adds nothing', async () => {
    const h = harness();
    await h.rec.down(300);
    h.advance(301_000);
    expect(h.rec.snapshot().state).toBe('kept');
    h.rec.up(false);
    expect(h.rec.snapshot().state).toBe('kept');
    expect(h.sent).toHaveLength(0);
  });

  it('keep while a recording is active is refused and leaves the recording alone', async () => {
    const h = harness();
    await h.rec.press();
    expect(h.rec.keep(note, 3, '')).toBe(false);
    expect(h.rec.snapshot().state).toBe('lock');
    h.rec.drop();
    expect(h.rec.keep(note, 3, '')).toBe(true);
    expect(h.rec.snapshot()).toMatchObject({ state: 'kept', seconds: 3 });
    h.rec.sendNow();
    expect(h.sent).toHaveLength(1);
  });
});
