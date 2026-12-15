import { profileHeaders } from '@humanctl/board/storage';
// Tap to start or stop recording. Cut each piece at the first 0.4 s pause after 15 s of recording
// or at 45 s. Wait for the meter to detect sound before looking for pauses. Use animation frames
// for timing and open the next recorder on the same mic before stopping the current one when possible.
// Each piece records its start time and [card, ms] for each change of top card, starting at zero.
//
// Discard pieces shorter than 0.4 s. Queue offline, 408, 429 and 5xx failures for the next send,
// dropping the oldest if more than 20 wait. Pause while the page is hidden or Results is open
// and resume on return. Stop cleanly if the system ends the audio track.
//
// Keep the board's hidden flag with each piece so it can upload with ?hidden=1 even after Hidden turns
// off. If another device hides the board during recording, retry a hidden 403 once with ?hidden=1.
//
// When a run changes boards, aim() cuts the current piece for the previous board and starts one for
// the new board. The microphone stays open across the transition.

const PIECE_MIN_MS = 15_000;
const PIECE_MAX_MS = 45_000;
const PAUSE_MS = 400;
const QUIET_BELOW = 6; // of 128, the meter's loudest sample
const QUEUE_MAX = 20;
const MARKS_MAX = 400;
const MIMES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export interface TalkPieceOut { blob: Blob; wall: number; ms: number; marks: Array<[string, number]>; boardId: string; hidden: boolean }

export interface TalkEnv {
  getUserMedia: () => Promise<MediaStream>;
  /** Throws where the browser runs one recorder at a time and one is running. */
  newRecorder: (stream: MediaStream) => MediaRecorder;
  /** The loudest sample now, 0 to 128; null with no AudioContext. */
  meter: (stream: MediaStream) => { peak: () => number; close: () => void } | null;
  now: () => number;
  wall: () => number;
  frame: (fn: (t: number) => void) => number;
  cancelFrame: (id: number) => void;
  /** Sends one piece; the status, 'hidden' when refused because the board is hidden, or null offline. */
  post: (piece: TalkPieceOut) => Promise<number | 'hidden' | null>;
  hidden: () => boolean;
}

/** `starting`: the microphone was asked for and has not answered. `paused`: stopped for a covered board or hidden page, and
 *  starts again on return. `on` is true only in `on`. */
export type TalkState = 'idle' | 'starting' | 'on' | 'paused';

export interface TalkSnapshot { state: TalkState; on: boolean; clock: string; message: string }

export const talkClock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The browser's parts and the board's talk route (POST /api/boards/<id>/talk). */
export function browserTalkEnv(): TalkEnv {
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
          peak: () => { an.getByteTimeDomainData(buf); let p = 0; for (const v of buf) { const d = Math.abs(v - 128); if (d > p) p = d; } return p; },
          close: () => { void ctx.close().catch(() => undefined); },
        };
      } catch { return null; }
    },
    now: () => performance.now(),
    wall: () => Date.now(),
    frame: (fn) => requestAnimationFrame(fn),
    cancelFrame: (id) => cancelAnimationFrame(id),
    post: async (x) => {
      try {
        const res = await fetch(`/api/boards/${encodeURIComponent(x.boardId)}/talk${x.hidden ? '?hidden=1' : ''}`, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual', body: x.blob,
          headers: { ...profileHeaders(), 'x-humanctl-client': 'page', 'content-type': x.blob.type || 'audio/webm', 'x-talk-start': new Date(x.wall).toISOString(), 'x-talk-seconds': (x.ms / 1000).toFixed(1), 'x-talk-marks': encodeURIComponent(JSON.stringify(x.marks.slice(0, MARKS_MAX))) },
        });
        if (res.type === 'opaqueredirect') return 401;
        if (res.status === 403) {
          const body = await res.json().catch(() => null) as { hidden?: unknown } | null;
          if (body?.hidden === true) return 'hidden';
        }
        return res.status;
      } catch { return null; }
    },
    hidden: () => document.visibilityState === 'hidden',
  };
}

interface Piece { rec: MediaRecorder; chunks: Blob[]; t0: number; wall: number; marks: Array<[string, number]>; ms: number; next: boolean; boardId: string; hidden: boolean }

export class TalkControl {
  private snap: TalkSnapshot = { state: 'idle', on: false, clock: '0:00', message: '' };
  private readonly listeners = new Set<() => void>();
  // A paused recording waits for the board and the page to both be visible.
  private boardCovered = false;
  private pageHidden = false;
  private n = 0;
  private stream: MediaStream | null = null;
  private meter: { peak: () => number; close: () => void } | null = null;
  private piece: Piece | null = null;
  private raf = 0;
  private began = 0;
  private at = 0;
  private quiet = 0;
  private heard = false;
  private top = '';
  private busy = false;
  private sent = 0;
  /** aim() sets the board and visibility flag for the next piece. */
  private target = { boardId: '', hidden: false };
  readonly queue: TalkPieceOut[] = [];
  private readonly env: TalkEnv;
  private readonly track: (event: string, props: Record<string, string | number | boolean>) => void;

  constructor(env: TalkEnv, track: (event: string, props: Record<string, string | number | boolean>) => void) {
    this.env = env;
    this.track = track;
  }

  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  snapshot = (): TalkSnapshot => this.snap;
  private set(next: Partial<TalkSnapshot>): void {
    this.snap = { ...this.snap, ...next };
    for (const l of this.listeners) l();
  }

  /** The button. */
  toggle(topCard: string): void {
    if (this.snap.state === 'idle') void this.start(true, topCard); else this.stop('button');
  }

  /**
   * Keep recording when a run changes boards. Send the current piece to its original board and
   * start a new piece for this board with topCard at time zero.
   */
  aim(boardId: string, hidden: boolean, topCard = ''): void {
    const moved = boardId !== this.target.boardId;
    // Visibility can change during a recording, even from another device. Keep the original flag
    // on this piece and use the updated flag for the next one.
    const flipped = !moved && hidden !== this.target.hidden;
    this.target = { boardId, hidden };
    if (!moved && !flipped) { this.topChanged(topCard); return; }
    this.top = topCard;
    if (!this.snap.on || !this.stream) return;
    if (moved) this.track('talk_handoff', { pieces: this.sent + this.queue.length });
    this.cut(false);
  }

  async start(byTap: boolean, topCard: string): Promise<void> {
    if (this.snap.state === 'on' || this.snap.state === 'starting') return;
    if (this.boardCovered || this.pageHidden || this.env.hidden()) return;
    if (!this.target.boardId) { if (this.snap.state === 'paused') this.set({ state: 'idle' }); return; }
    // The card or even the board can change before permission arrives. Keep the live top through the await.
    this.top = topCard;
    const n = ++this.n;
    this.set({ state: 'starting', message: byTap ? '' : this.snap.message });
    let stream: MediaStream;
    try {
      stream = await this.env.getUserMedia();
    } catch (err) {
      if (this.n !== n) return;
      this.set({ state: 'idle' });
      const name = (err as { name?: string } | null)?.name;
      if (byTap) this.set({ message: name === 'NotAllowedError' || name === 'SecurityError' ? 'Mic blocked' : 'No mic' });
      return;
    }
    // A stop while the microphone was opening bumped n: the stream is closed unused and the state is already settled.
    if (this.n !== n) { for (const t of stream.getTracks()) t.stop(); return; }
    if (this.env.hidden()) { for (const t of stream.getTracks()) t.stop(); this.set({ state: 'idle' }); return; }
    this.stream = stream;
    this.began = this.env.now();
    this.at = 0;
    this.heard = false;
    this.meter = this.env.meter(stream);
    // The system took the microphone (a call, another app): stop cleanly and keep what was said.
    for (const t of stream.getTracks()) t.addEventListener('ended', () => { if (this.stream === stream) this.stop('ended'); });
    try {
      this.open();
    } catch {
      for (const t of stream.getTracks()) t.stop();
      this.stream = null;
      this.set({ state: 'idle', ...(byTap ? { message: 'No mic' } : {}) });
      return;
    }
    this.set({ state: 'on', on: true, clock: '0:00', message: '' });
    this.track('talk_started', { by_tap: byTap });
    this.raf = this.env.frame(this.tick);
  }

  stop(why: string): void {
    this.halt(why);
    if (this.snap.state !== 'idle') this.set({ state: 'idle', on: false });
  }

  /** Ends whatever is running or pending, and always bumps the token so a start still awaiting the microphone closes
   *  its stream on arrival. Leaves the state to the caller. */
  private halt(why: string): void {
    this.n += 1;
    if (!this.snap.on) return;
    this.env.cancelFrame(this.raf);
    this.cut(true);
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.meter?.close();
    this.stream = null;
    this.meter = null;
    this.track('talk_stopped', { why, seconds: Math.round((this.env.now() - this.began) / 1000), pieces: this.sent + this.queue.length });
  }

  /** A covered board or hidden page stops what runs or starts until the person returns. Leaving the board
   *  (stop) from `paused` goes to idle, so it never restarts on return. */
  private pause(why: string): void {
    if (this.snap.state !== 'on' && this.snap.state !== 'starting') return;
    this.halt(why);
    this.set({ state: 'paused', on: false });
  }

  private resume(topCard: string): void {
    if (this.snap.state === 'paused') void this.start(false, topCard);
  }

  /** The card on top changed: one mark on the piece's clock. */
  topChanged(card: string): void {
    if (this.snap.state === 'starting') { this.top = card; return; }
    if (!this.snap.on || !card || card === this.top) return;
    this.top = card;
    if (this.piece) this.piece.marks.push([card, Math.round(this.env.now() - this.piece.t0)]);
  }

  /** A temporary cover hides the Stop button. Wait until it is back. */
  covered(on: boolean, topCard: string, why = 'results'): void {
    this.boardCovered = on;
    if (on) { this.pause(why); return; }
    this.resume(topCard);
  }

  /** The page hid or came back. */
  visibility(hidden: boolean, topCard: string): void {
    this.pageHidden = hidden;
    if (hidden) { this.pause('hidden'); return; }
    this.resume(topCard);
    this.send();
  }

  private open(): void {
    const rec = this.env.newRecorder(this.stream!);
    const p: Piece = { rec, chunks: [], t0: this.env.now(), wall: this.env.wall(), marks: this.top ? [[this.top, 0]] : [], ms: 0, next: false, ...this.target };
    rec.addEventListener('dataavailable', (e) => { if (e.data.size) p.chunks.push(e.data); });
    rec.addEventListener('stop', () => {
      if (!p.ms) p.ms = this.env.now() - p.t0;
      const blob = new Blob(p.chunks, { type: rec.mimeType || 'audio/webm' });
      p.chunks = [];
      if (blob.size && p.ms > PAUSE_MS) { this.queue.push({ blob, wall: p.wall, marks: p.marks, ms: p.ms, boardId: p.boardId, hidden: p.hidden }); if (this.queue.length > QUEUE_MAX) this.queue.shift(); }
      this.send();
      if (p.next && this.snap.on && this.stream && !this.piece) { try { this.open(); } catch { this.stop('recorder'); } }
    });
    rec.start(1000);
    this.piece = p;
    this.quiet = 0;
  }

  /** Ends the piece in hand; the next opens first, so the two overlap by a few milliseconds of the pause. */
  private cut(last: boolean): void {
    const p = this.piece;
    const more = !last && this.snap.on && !!this.stream;
    let opened = false;
    this.piece = null;
    if (more) { try { this.open(); opened = true; } catch { /* one recorder at a time */ } }
    // One recorder at a time: the next piece opens once this one has stopped (its stop event).
    if (more && !opened && p) p.next = true;
    if (p) { p.ms = this.env.now() - p.t0; try { if (p.rec.state !== 'inactive') p.rec.stop(); } catch { /* stopped */ } }
    if (more && !opened && !p) { try { this.open(); } catch { this.stop('recorder'); } }
  }

  /** Sends the oldest waiting piece; refused for good (a 4xx but 408 and 429) leaves the line too. A piece refused
   *  because its board was hidden after it opened goes again once, with the board's hidden flag. */
  send(): void {
    if (this.busy || !this.queue.length) return;
    const x = this.queue[0]!;
    this.busy = true;
    void this.env.post(x).then((got) => {
      this.busy = false;
      if (got === 'hidden' && !x.hidden && this.queue[0] === x) {
        this.queue[0] = { ...x, hidden: true };
        this.track('talk_hidden_retry', {});
        this.send();
        return;
      }
      const status = got === 'hidden' ? 403 : got;
      if (status !== null && ((status >= 200 && status < 300) || (status >= 400 && status < 500 && status !== 408 && status !== 429))) {
        this.queue.shift();
        if (status < 300) this.sent += 1;
        this.send();
      }
    });
  }

  private readonly tick = (now: number): void => {
    if (!this.snap.on) return;
    this.raf = this.env.frame(this.tick);
    if (now - this.at < 100) return;
    this.at = now;
    const clock = talkClock(now - this.began);
    if (clock !== this.snap.clock) this.set({ clock });
    const p = this.piece;
    if (!p) return;
    const peak = this.meter ? this.meter.peak() : 0;
    // Quiet for 0.4 s is a pause between sentences. A meter that has heard nothing may not be running (a
    // suspended audio context reads flat), so until it hears sound every piece runs to the cap.
    if (peak >= QUIET_BELOW) this.heard = true;
    if (this.heard && peak < QUIET_BELOW) { if (!this.quiet) this.quiet = now; } else this.quiet = 0;
    const age = now - p.t0;
    if (age >= PIECE_MAX_MS || (age >= PIECE_MIN_MS && this.quiet && now - this.quiet >= PAUSE_MS)) this.cut(false);
  };
}
