// Voice reply controls
//   - Hold the mic to record and let go to send. A release in the first 0.6 s, or a hold the system takes away (a
//     permission prompt, a gesture), keeps recording hands-free: nothing is sent by accident.
//   - Sliding over 80 px left while holding shows "Release to cancel"; letting go there deletes it.
//   - A tap, click, Enter or Space records hands-free with the bin and Send; Enter sends and Escape deletes.
//   - It stops at 300 s, or when the page hides, and waits as "Ready to send"; one still arming is dropped.
//   - The microphone opens for one recording with echo cancellation, noise suppression and gain control, and every
//     track stops after; webm/opus, mp4 or ogg/opus at 48 kbps.
//   - Only finalization needs a timeout. The clock, the level and the cap run on animation frames.
// The browser's parts come in through RecorderEnv, so the rules can be tested without a browser.

import type { RecorderState } from '@humanctl/ui/blocks/voice-recorder';

export const VOICE_MAX_SECONDS = 300;
const TAP_MS = 600;
const CANCEL_PX = 80;
const LEVEL_MS = 70;
const BARS = 48;
const LEVELS_KEPT = 160;
const MIMES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export type After = 'keep' | 'send' | 'drop';

/** The recorder's one state. `arm`: the microphone is opening (`held`: the finger is still down). `stopping`: the
 *  recorder was told to stop and has not said so; `after` is what happens to the note and departure can cancel a Send;
 *  `from` is the look it keeps until then. */
export type VoiceState =
  | { s: 'idle' }
  | { s: 'arm'; held: boolean }
  | { s: 'hold' }
  | { s: 'lock' }
  | { s: 'stopping'; after: After; from: 'hold' | 'lock' }
  | { s: 'kept'; blob: Blob; peaks: string };

/** One per user or system happening. `up`: `short` is a release under 0.6 s, `cancel` the slide past 80 px. */
export type VoiceEvent =
  | { t: 'down' }
  | { t: 'opened' }
  | { t: 'up'; taken: boolean; short: boolean; cancel: boolean }
  | { t: 'stop'; after: After }
  | { t: 'drop' }
  | { t: 'recorded'; blob: Blob | null; peaks: string }
  | { t: 'keep'; blob: Blob; peaks: string }
  | { t: 'reset' };

const never = (x: never): never => x;

/** The rules, with no browser: what each event does in each state. Events that do not apply leave the state as is. */
export function transition(st: VoiceState, ev: VoiceEvent): VoiceState {
  switch (ev.t) {
    case 'down': return st.s === 'idle' ? { s: 'arm', held: true } : st;
    // If the hold ends before the mic opens, continue hands-free.
    case 'opened': return st.s === 'arm' ? { s: st.held ? 'hold' : 'lock' } : st;
    case 'up':
      if (st.s === 'arm') return { s: 'arm', held: false };
      if (st.s !== 'hold') return st; // a cap or a stop already ended the hold
      if (ev.cancel) return { s: 'stopping', after: 'drop', from: 'hold' };
      if (ev.taken || ev.short) return { s: 'lock' };
      return { s: 'stopping', after: 'send', from: 'hold' };
    case 'stop': return st.s === 'hold' || st.s === 'lock' ? { s: 'stopping', after: ev.after, from: st.s } : st;
    // The bin: while recording it stops and deletes; while stopping the first decision stands.
    case 'drop':
      if (st.s === 'hold' || st.s === 'lock') return { s: 'stopping', after: 'drop', from: st.s };
      return st.s === 'stopping' ? st : { s: 'idle' };
    // The recorder stopped, on our word or its own (the system took the microphone: kept, never sent).
    case 'recorded': {
      const after: After = st.s === 'stopping' ? st.after : 'keep';
      if (st.s === 'idle' || st.s === 'arm' || st.s === 'kept') return st;
      if (after !== 'keep' || !ev.blob || !ev.blob.size) return { s: 'idle' };
      return { s: 'kept', blob: ev.blob, peaks: ev.peaks };
    }
    case 'keep': return st.s === 'idle' ? { s: 'kept', blob: ev.blob, peaks: ev.peaks } : st;
    case 'reset': return { s: 'idle' };
    default: return never(ev);
  }
}

const view = (st: VoiceState): RecorderState | '' => (st.s === 'idle' ? '' : st.s === 'stopping' ? st.from : st.s);

export interface RecorderSnapshot { state: RecorderState | ''; cancel: boolean; seconds: number; levels: number[] }

/** What the recorder needs from the browser. */
export interface RecorderEnv {
  getUserMedia: () => Promise<MediaStream>;
  newRecorder: (stream: MediaStream) => MediaRecorder;
  /** A level meter on the stream: the loudest sample now, 0 to 1. Null when there is no AudioContext. */
  meter: (stream: MediaStream) => { level: () => number; close: () => void } | null;
  now: () => number;
  frame: (fn: (t: number) => void) => number;
  cancelFrame: (id: number) => void;
}

export interface RecorderHooks {
  confirm?: () => Promise<boolean>;
  /** A note to send: the recording, its length by the page's count, and bars from the meter until the server's arrive. */
  send: (blob: Blob, seconds: number, peaks: string, interrupted: boolean) => void;
  notify: (line: string, ms?: number) => void;
  track: (event: string, props?: Record<string, string | number | boolean>) => void;
}

/** The browser's own parts, used on the page. */
export function browserEnv(): RecorderEnv {
  return {
    getUserMedia: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }),
    newRecorder: (stream) => {
      const mime = MIMES.find((m) => MediaRecorder.isTypeSupported(m));
      try { return new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined); } catch { return new MediaRecorder(stream); }
    },
    meter: (stream) => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        const ctx = new Ctx();
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        const buf = new Uint8Array(an.fftSize);
        ctx.createMediaStreamSource(stream).connect(an);
        if (ctx.state === 'suspended') void ctx.resume();
        return {
          level: () => {
            an.getByteTimeDomainData(buf);
            let peak = 0;
            for (const v of buf) { const d = Math.abs(v - 128); if (d > peak) peak = d; }
            return peak / 128;
          },
          close: () => { void ctx.close().catch(() => undefined); },
        };
      } catch {
        return null;
      }
    },
    now: () => performance.now(),
    frame: (fn) => requestAnimationFrame(fn),
    cancelFrame: (id) => cancelAnimationFrame(id),
  };
}

/** Show the mic only in browsers that can record. */
export const canRecord = (): boolean => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

/** The meter's samples as the bubble's bars (0 to v), until the server's own arrive (voPeaks). */
export function meterPeaks(bars: number[]): string {
  if (!bars.length) return '';
  const top = Math.max(...bars) || 1;
  let out = '';
  for (let i = 0; i < BARS; i += 1) {
    const a = Math.floor((i * bars.length) / BARS);
    const z = Math.max(a + 1, Math.floor(((i + 1) * bars.length) / BARS));
    out += Math.min(31, Math.round(Math.sqrt(Math.max(...bars.slice(a, z)) / top) * 31)).toString(32);
  }
  return out;
}

export class VoiceRecorderControl {
  private snap: RecorderSnapshot = { state: '', cancel: false, seconds: 0, levels: [] };
  private st: VoiceState = { s: 'idle' };
  private readonly listeners = new Set<() => void>();
  private n = 0;
  private x0 = 0;
  private pressedAt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private delayed = false;
  private ended = false;
  private partial = false;
  private t0 = 0;
  private barAt = 0;
  private bars: number[] = [];
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private meter: { level: () => number; close: () => void } | null = null;
  private raf = 0;
  private secs = 0;

  private readonly env: RecorderEnv;
  private readonly hooks: RecorderHooks;
  constructor(env: RecorderEnv, hooks: RecorderHooks) {
    this.env = env;
    this.hooks = hooks;
  }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  snapshot = (): RecorderSnapshot => this.snap;
  get active(): boolean { return this.st.s !== 'idle'; }

  get finalizing(): boolean { return this.st.s === 'stopping'; }
  get waiting(): boolean { return this.finalizing && this.delayed; }
  get interrupted(): boolean { return this.partial; }
  get hasAudio(): boolean { return this.chunks.length > 0; }

  private set(next: Partial<RecorderSnapshot>): void {
    this.snap = { ...this.snap, ...next };
    for (const l of this.listeners) l();
  }

  /** Runs one event through `transition`, shows the result, and asks the recorder to stop when the state just became
   *  stopping. Returns the state before. */
  private go(ev: VoiceEvent, extra: Partial<RecorderSnapshot> = {}): VoiceState {
    const prev = this.st;
    this.st = transition(prev, ev);
    this.set({ state: view(this.st), ...extra });
    if (this.st.s === 'stopping' && prev.s !== 'stopping') this.halt();
    return prev;
  }

  private release(): void {
    this.env.cancelFrame(this.raf);
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.meter?.close();
    this.stream = null;
    this.meter = null;
  }

  /** Back to the empty field: stops a recorder still running and drops what it had. */
  reset(): void {
    this.n += 1;
    clearTimeout(this.timer);
    this.delayed = this.ended = this.partial = false;
    const rec = this.rec;
    this.rec = null;
    if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* already stopped */ } }
    this.release();
    this.chunks = [];
    this.bars = [];
    this.st = transition(this.st, { t: 'reset' });
    this.set({ state: '', cancel: false, seconds: 0, levels: [] });
  }

  /** A finger, the mouse, or (x 0) a key on the mic. */
  async down(x: number): Promise<void> {
    if (this.active) return;
    const n = ++this.n;
    this.pressedAt = this.env.now();
    this.x0 = x;
    this.chunks = [];
    this.bars = [];
    this.secs = 0;
    this.go({ t: 'down' }, { cancel: false, seconds: 0, levels: [] });
    try {
      if (this.hooks.confirm && !await this.hooks.confirm()) { if (n === this.n) this.reset(); return; }
      if (n !== this.n) return;
      const stream = await this.env.getUserMedia();
      if (n !== this.n) { for (const t of stream.getTracks()) t.stop(); return; }
      this.stream = stream;
      if (this.hooks.confirm) {
        for (const t of stream.getTracks()) t.enabled = false;
        if (!await this.hooks.confirm()) { if (n === this.n) this.reset(); return; }
        if (n !== this.n) return;
        for (const t of stream.getTracks()) t.enabled = true;
      }
      const rec = this.env.newRecorder(stream);
      this.rec = rec;
      rec.addEventListener('dataavailable', (e) => {
        if (n !== this.n || rec !== this.rec || !e.data.size) return;
        this.chunks.push(e.data);
        if (this.ended) this.stopped(rec);
        else if (this.waiting) this.set({}); // Invalidate an outstanding choice to stop waiting.
      });
      rec.addEventListener('stop', () => { if (n === this.n) this.stopped(rec); });
      rec.addEventListener('error', () => {
        if (n !== this.n || rec !== this.rec) return;
        this.partial = true;
        this.hidden();
      });
      rec.start(1000);
      this.t0 = this.env.now();
      this.barAt = 0;
      this.meter = this.env.meter(stream);
    } catch (err) {
      if (this.n !== n) return;
      this.reset();
      const name = (err as { name?: string } | null)?.name;
      this.hooks.notify(name === 'NotAllowedError' || name === 'SecurityError' ? 'The microphone is blocked for this site. Allow it in the browser settings to send voice notes.' : 'No microphone was found.', 4500);
      return;
    }
    this.go({ t: 'opened' });
    this.hooks.track('voice_started', { mode: (this.st as VoiceState).s === 'hold' ? 'hold' : 'tap' });
    this.raf = this.env.frame(this.tick);
  }

  move(x: number): void {
    const cancel = this.x0 - x > CANCEL_PX;
    if (this.st.s === 'arm' && this.st.held && cancel) this.reset();
    if (this.st.s !== 'hold') return;
    if (cancel !== this.snap.cancel) this.set({ cancel });
  }

  /** Letting go sends; within 0.6 s, or when the system took the hold (taken), it stays on hands-free. */
  up(taken: boolean): void {
    const now = this.env.now();
    const long = now - this.pressedAt >= TAP_MS;
    if (this.st.s === 'arm' && this.st.held && (taken || long)) { this.reset(); return; }
    if (this.st.s === 'hold' && (taken && this.snap.cancel || long && now - this.t0 < TAP_MS && !this.snap.cancel)) { this.hidden(); return; }
    this.go({ t: 'up', taken, short: !long, cancel: this.snap.cancel });
  }

  /** A key on the mic: records hands-free (Enter or Space). */
  async press(): Promise<void> {
    if (this.active) return;
    const started = this.down(0);
    this.up(false);
    await started;
  }

  /** The bin, or Escape. */
  drop(): void {
    if (!this.finalizing) this.reset();
  }

  /** Send: hands-free, it stops and sends; a kept note goes as it is. */
  sendNow(): void {
    if (this.st.s === 'lock') { this.go({ t: 'stop', after: 'send' }); return; }
    if (this.st.s === 'kept') {
      const { blob, peaks } = this.st;
      const secs = this.snap.seconds;
      const interrupted = this.partial;
      this.reset();
      this.hooks.send(blob, secs, peaks, interrupted);
    }
  }

  /** When the page hides, keep a recording as Ready to send and cancel a pending mic request. */
  hidden(): void {
    if (this.st.s === 'arm') this.reset();
    else if (this.st.s === 'stopping' && this.st.after === 'send') this.st = { ...this.st, after: 'keep' };
    else if (this.st.s === 'hold' || this.st.s === 'lock') this.go({ t: 'stop', after: 'keep' });
  }

  /**
   * Restore a failed upload as Ready to send. If the recorder is busy or holds another note,
   * return false so the caller keeps the failed note until the recorder is idle.
   */
  keep(blob: Blob, seconds: number, peaks: string, interrupted = false): boolean {
    if (this.active) return false;
    this.partial = interrupted;
    this.go({ t: 'keep', blob, peaks }, { cancel: false, seconds, levels: [] });
    return true;
  }

  /** Asks the recorder to stop; its stop event ends in `stopped`. */
  private halt(): void {
    this.secs = (this.env.now() - this.t0) / 1000;
    if (this.st.s === 'stopping' && this.st.after === 'drop') { this.reset(); return; }
    const rec = this.rec;
    this.timer = setTimeout(() => this.waitForAudio(rec), 5000);
    try {
      if (rec && rec.state !== 'inactive') rec.stop();
      else this.hidden();
    } catch { this.waitForAudio(rec); }
    finally { if (this.stream) this.release(); }
  }

  // Keep accepting late bytes. A timeout never submits a fragment or throws away a note.
  private waitForAudio(rec: MediaRecorder | null): void {
    if (rec !== this.rec || !this.finalizing) return;
    clearTimeout(this.timer);
    this.hidden();
    this.delayed = true;
    this.set({ state: '' });
  }

  finishWaiting(snapshot: RecorderSnapshot): void {
    if (!this.waiting || this.snap !== snapshot) return;
    if (!this.hasAudio) { this.reset(); return; }
    this.partial = true;
    this.stopped(this.rec);
  }

  // Also runs when the system took the microphone. An empty stop may still have a late chunk.
  private stopped(rec: MediaRecorder | null): void {
    if (rec !== this.rec) return;
    clearTimeout(this.timer);
    if (this.st.s !== 'stopping') {
      this.partial = true;
      this.secs = (this.env.now() - this.t0) / 1000;
    }
    if (this.stream) this.release();
    if (!this.hasAudio) {
      this.ended = true;
      this.st = transition(this.st, { t: 'stop', after: 'keep' });
      this.waitForAudio(rec);
      return;
    }
    this.delayed = this.ended = false;
    this.rec = null;
    const blob = new Blob(this.chunks, { type: rec?.mimeType || 'audio/webm' });
    const secs = this.secs;
    const peaks = meterPeaks(this.bars);
    const prev = this.st;
    this.chunks = [];
    this.bars = [];
    this.st = transition(prev, { t: 'recorded', blob, peaks });
    if (this.st.s === 'kept') { this.set({ state: 'kept', cancel: false, seconds: secs, levels: [] }); return; }
    this.set({ state: '', cancel: false, seconds: 0, levels: [] });
    if (prev.s === 'stopping' && prev.after === 'send' && blob.size) this.hooks.send(blob, secs, peaks, this.partial);
  }

  private readonly tick = (now: number): void => {
    if (this.st.s !== 'hold' && this.st.s !== 'lock') return;
    const seconds = (now - this.t0) / 1000;
    let levels = this.snap.levels;
    if (now - this.barAt >= LEVEL_MS) {
      this.barAt = now;
      const peak = this.meter ? this.meter.level() : 0;
      this.bars.push(peak);
      // Show the newest bars on the right and use a square root to lift quiet speech.
      // Keep enough bars for a laptop column at one every 5 px.
      levels = this.bars.slice(-LEVELS_KEPT).map((p) => Math.min(1, Math.sqrt(p) * 1.15));
    }
    if (Math.floor(seconds) !== Math.floor(this.snap.seconds) || levels !== this.snap.levels) this.set({ seconds, levels });
    if (seconds >= VOICE_MAX_SECONDS) { this.go({ t: 'stop', after: 'keep' }); return; }
    this.raf = this.env.frame(this.tick);
  };
}
