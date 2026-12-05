/*
 * The drag physics of a board card, ported from the Live mock's Board class: the card follows the finger
 * or mouse, the edge tints in the answer color, the round glyph and its word grow and arm at the line, a
 * fast flick commits, a short drag springs back. The screen is laid out at 440 x 956 and drawn smaller with
 * CSS zoom, so pointer movement is divided by the drawn scale.
 */

import type { Answer, Dir } from "./board-data";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function bez(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-5) break;
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    return sy(clamp(t, 0, 1));
  };
}

const E = {
  out: bez(0, 0, 0.58, 1),
  inout: bez(0.42, 0, 0.58, 1),
  fly: bez(0.2, 0.7, 0.3, 1),
  line: bez(0.3, 0.7, 0.4, 1),
  lift: bez(0.33, 1, 0.68, 1),
};

type Token = { stop: boolean };

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function tween(ms: number, ease: (t: number) => number, fn: (k: number) => void, token?: Token) {
  return new Promise<boolean>((res) => {
    if (ms <= 0) {
      fn(1);
      res(true);
      return;
    }
    const t0 = performance.now();
    const step = (t: number) => {
      if (token?.stop) return res(false);
      const k = Math.min(1, (t - t0) / ms);
      fn(ease(k));
      if (k < 1) requestAnimationFrame(step);
      else res(true);
    };
    requestAnimationFrame(step);
  });
}

function spring(from: number[], fn: (x: number[]) => void, instant: boolean, token?: Token, k = 420, c = 32) {
  return new Promise<boolean>((res) => {
    if (instant) {
      fn(from.map(() => 0));
      res(true);
      return;
    }
    const x = from.slice();
    const v = from.map(() => 0);
    let last = performance.now();
    const step = (t: number) => {
      if (token?.stop) return res(false);
      let dt = Math.min(32, t - last) / 1000;
      last = t;
      dt /= 4;
      for (let s = 0; s < 4; s++)
        for (let i = 0; i < x.length; i++) {
          const a = -k * x[i] - c * v[i];
          v[i] += a * dt;
          x[i] += v[i] * dt;
        }
      fn(x);
      if (x.every((q, i) => Math.abs(q) < 0.2 && Math.abs(v[i]) < 2)) {
        fn(x.map(() => 0));
        res(true);
      } else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

export function dirOf(x: number, y: number): Dir | null {
  if (-y > Math.abs(x) * 1.1 && -y > 14) return "up";
  if (y > Math.abs(x) * 1.1 && y > 14) return "down";
  if (Math.abs(x) > 8) return x > 0 ? "right" : "left";
  return null;
}
const distOf = (d: Dir, x: number, y: number) => (d === "up" ? -y : d === "down" ? y : d === "right" ? x : -x);

/** Layout sizes inside the 440 x 956 screen. */
const SCREEN_W = 440;
const STAGE_W = 408;
const STAGE_H = 656;
const LINE = Math.min(120, STAGE_W * 0.3);

export type EngineHost = {
  screen: () => HTMLElement | null;
  stage: () => HTMLElement | null;
  ctrl: () => HTMLElement | null;
  dot: () => HTMLElement | null;
  reduce: () => boolean;
  /** Is the visitor playing (the self-play has stopped)? */
  engaged: () => boolean;
  takeover: () => void;
  hold: () => void;
  /** visitor is false for the self-play's own swipes. */
  answer: (a: Answer, visitor: boolean) => void;
};

type Grab = {
  id: number;
  touch: boolean;
  sx: number;
  sy: number;
  /** Last pointer position, to pick the drag up again on the next card. */
  lx: number;
  ly: number;
  x0: number;
  y0: number;
  grabY: number;
  moved: boolean;
  samples: { t: number; x: number; y: number }[];
};

export class BoardEngine {
  busy = false;
  private x = 0;
  private y = 0;
  private r = 0;
  private sc = 1;
  private armed = false;
  private g: Grab | null = null;
  private token: Token = { stop: false };
  private host: EngineHost;
  private off: (() => void) | null = null;

  constructor(host: EngineHost) {
    this.host = host;
  }

  get held() {
    return this.g !== null;
  }

  top() {
    return this.host.stage()?.querySelector<HTMLElement>('[data-depth="0"]') ?? null;
  }

  /** Drawn size of one layout px. */
  private scale() {
    const s = this.host.screen();
    const w = s ? s.getBoundingClientRect().width : SCREEN_W;
    return w / SCREEN_W || 1;
  }

  private cancel() {
    this.token.stop = true;
    this.token = { stop: false };
    return this.token;
  }

  /** Listens on the screen, which outlives the stack (the round's end replaces it). */
  attach() {
    const stage = this.host.screen();
    if (!stage) return;
    const down = (e: PointerEvent) => this.down(e);
    const move = (e: PointerEvent) => this.move(e);
    const up = (e: PointerEvent) => this.up(e);
    stage.addEventListener("pointerdown", down);
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
    this.off = () => {
      stage.removeEventListener("pointerdown", down);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", up);
      stage.removeEventListener("pointercancel", up);
    };
  }

  detach() {
    this.cancel();
    this.off?.();
    this.off = null;
  }

  private apply() {
    const t = this.top();
    if (!t) return;
    t.style.transform = `translate(${this.x}px, ${this.y}px) rotate(${this.r}deg) scale(${this.sc})`;
  }

  /** While a card is held or flying, the cards under it follow --rise with no transition. */
  private live(on: boolean) {
    this.host.stage()?.toggleAttribute("data-live", on);
  }

  paint(px: number, py: number, grabY = 0.5) {
    this.live(true);
    this.x = px;
    this.y = py;
    this.r = clamp((px / STAGE_W) * 9 * (grabY < 0.5 ? 1 : -1), -7, 7);
    this.apply();
    const dir = dirOf(px, py);
    const p = dir ? Math.min(1.25, distOf(dir, px, py) / LINE) : 0;
    const armed = p >= 1 || (this.armed && p >= 0.92);
    this.overlay(dir, p, armed);
  }

  overlay(dir: Dir | null, p: number, armed: boolean) {
    const t = this.top();
    const fx = t?.querySelector<HTMLElement>("[data-fx]");
    if (fx) {
      fx.dataset.dir = dir ?? "";
      fx.style.setProperty("--p", String(p));
      fx.style.setProperty("--sx", `${Math.max(14, Math.abs(this.x) + 14)}px`);
      fx.style.setProperty("--sy", `${Math.max(0, -this.y)}px`);
      fx.style.setProperty("--sd", `${Math.max(0, this.y)}px`);
      if (armed && !this.armed) {
        fx.removeAttribute("data-armed");
        void fx.offsetWidth;
      }
      fx.toggleAttribute("data-armed", armed);
    }
    this.armed = armed;
    this.host.stage()?.style.setProperty("--rise", String(Math.min(1, p)));
    const ctrl = this.host.ctrl();
    if (ctrl) {
      ctrl.dataset.drag = dir ?? "";
      ctrl.style.setProperty("--dp", String(Math.min(1, p)));
      ctrl.querySelectorAll<HTMLElement>("[data-dir]").forEach((b) => {
        b.toggleAttribute("data-on", b.dataset.dir === dir);
        b.toggleAttribute("data-armed", b.dataset.dir === dir && armed);
      });
    }
  }

  /** After the cards change: the new top card starts at rest. */
  settle() {
    this.x = 0;
    this.y = 0;
    this.r = 0;
    this.sc = 1;
    this.armed = false;
    this.live(false);
    this.overlay(null, 0, false);
    this.busy = false;
    this.rebase();
  }

  /** A finger that came down while a card was flying picks up the next card from where it is now. */
  private rebase() {
    const g = this.g;
    if (!g) return;
    g.sx = g.lx;
    g.sy = g.ly;
    g.x0 = this.x;
    g.y0 = this.y;
    g.moved = false;
    g.samples = [{ t: performance.now(), x: this.x, y: this.y }];
    this.top()?.setAttribute("data-held", "");
  }

  /** A finger on the phone's screen, for the self-play. Coordinates in screen layout px. */
  private touch(x: number, y: number, on: boolean) {
    const d = this.host.dot();
    if (!d) return;
    d.style.transform = `translate(${x}px, ${y}px)`;
    d.toggleAttribute("data-on", on);
  }

  private down(e: PointerEvent) {
    if (e.button > 0) return;
    const t = this.top();
    if (!t || !(e.target instanceof Node) || !t.contains(e.target)) return;
    const touch = e.pointerType === "touch";
    // A mouse or pen press takes over at once. A touch takes over once it moves, so a thumb that only
    // scrolls the page past the card does not stop the self-play.
    if (!touch) this.host.takeover();
    else this.host.hold();
    this.host.screen()?.setPointerCapture(e.pointerId);
    const r = t.getBoundingClientRect();
    this.g = {
      id: e.pointerId,
      touch,
      sx: e.clientX,
      sy: e.clientY,
      lx: e.clientX,
      ly: e.clientY,
      x0: this.x,
      y0: this.y,
      grabY: (e.clientY - r.top) / (r.height || 1),
      moved: false,
      samples: [{ t: e.timeStamp, x: this.x, y: this.y }],
    };
    // While a card is still flying off, the grab waits for the next one (see rebase).
    if (this.busy) return;
    this.cancel();
    this.touch(0, 0, false);
    t.setAttribute("data-held", "");
    if (!this.host.reduce())
      void tween(140, E.lift, (k) => {
        this.sc = 1 + 0.012 * k;
        this.apply();
      });
  }

  private move(e: PointerEvent) {
    const g = this.g;
    if (!g || e.pointerId !== g.id) return;
    g.lx = e.clientX;
    g.ly = e.clientY;
    const s = this.scale();
    const dx = (e.clientX - g.sx) / s;
    const dy = (e.clientY - g.sy) / s;
    const px = g.x0 + dx;
    const py = g.y0 + dy;
    if (Math.hypot(dx, dy) > 6) g.moved = true;
    // Before the visitor plays, a touch card only moves sideways (touch-action: pan-y): an upward or
    // downward thumb scrolls the page, and the browser cancels the pointer.
    if (g.touch && !this.host.engaged() && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) this.host.takeover();
    if (this.busy) return;
    g.samples.push({ t: e.timeStamp, x: px, y: py });
    if (g.samples.length > 6) g.samples.shift();
    this.paint(px, py, g.grabY);
  }

  private up(e: PointerEvent) {
    const g = this.g;
    if (!g || e.pointerId !== g.id) return;
    this.g = null;
    const t = this.top();
    t?.removeAttribute("data-held");
    if (this.busy) return;
    if (!this.host.reduce())
      void tween(140, E.lift, (k) => {
        this.sc = 1.012 - 0.012 * k;
        this.apply();
      });
    else this.sc = 1;
    if (!g.moved || e.type === "pointercancel") {
      void this.springBack();
      return;
    }
    const a = g.samples[0];
    const b = g.samples[g.samples.length - 1];
    let vx = 0;
    let vy = 0;
    if (a && b && e.timeStamp - b.t <= 90) {
      const dt = Math.max(16, b.t - a.t);
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }
    const dir = dirOf(this.x, this.y);
    const fast =
      dir === "up"
        ? -vy > 0.55
        : dir === "down"
          ? vy > 0.55
          : !!(dir && Math.sign(vx) === (dir === "right" ? 1 : -1) && Math.abs(vx) > 0.55);
    if (dir && (distOf(dir, this.x, this.y) >= LINE || fast)) void this.commit(dir, vx, vy);
    else void this.springBack();
  }

  async springBack() {
    const tk = this.cancel();
    this.live(false);
    this.overlay(null, 0, false);
    const from = [this.x, this.y, this.r];
    await spring(
      from,
      ([x, y, r]) => {
        this.x = x;
        this.y = y;
        this.r = r;
        this.apply();
      },
      this.host.reduce(),
      tk,
    );
  }

  async commit(dir: Dir, vx = 0, vy = 0, visitor = true) {
    const t = this.top();
    if (!t || this.busy) return;
    this.busy = true;
    this.cancel();
    this.live(true);
    const speed = Math.max(1.6, Math.hypot(vx, vy));
    const vert = dir === "up" || dir === "down";
    const x0 = this.x;
    const y0 = this.y;
    const r0 = this.r;
    const tx = vert ? x0 * 0.4 : (dir === "right" ? 1 : -1) * STAGE_W * 1.25;
    const ty = dir === "up" ? -STAGE_H * 1.15 : dir === "down" ? STAGE_H * 1.15 : y0 + vy * 220;
    const tr = vert ? 0 : dir === "right" ? 14 : -14;
    const ms = this.host.reduce() ? 0 : Math.max(220, Math.min(420, 900 / speed));
    this.overlay(dir, 1, true);
    await tween(ms, E.fly, (k) => {
      this.x = x0 + (tx - x0) * k;
      this.y = y0 + (ty - y0) * k;
      this.r = r0 + (tr - r0) * k;
      this.apply();
      t.style.opacity = String(1 - 0.4 * k);
    });
    // The host re-renders the stack and calls settle(), which clears busy.
    this.host.answer(dir, visitor);
  }

  /** A button or an arrow key: the card leans to the line, then goes. */
  async press(dir: Dir) {
    if (this.busy || this.g || !this.top()) return;
    const tk = this.cancel();
    const vert = dir === "up" || dir === "down";
    const tx = vert ? 0 : dir === "right" ? LINE : -LINE;
    const ty = dir === "up" ? -LINE : dir === "down" ? LINE : 0;
    const x0 = this.x;
    const y0 = this.y;
    if (!this.host.reduce()) {
      const ok = await tween(160, E.line, (k) => this.paint(x0 + (tx - x0) * k, y0 + (ty - y0) * k), tk);
      if (!ok) return;
    }
    await this.commit(dir, vert ? 0 : Math.sign(tx) * 1.8, dir === "up" ? -1.8 : dir === "down" ? 1.8 : 0);
  }

  async skip() {
    const t = this.top();
    if (!t || this.busy || this.g) return;
    this.busy = true;
    this.cancel();
    this.overlay(null, 0, false);
    const y0 = this.y;
    await tween(this.host.reduce() ? 0 : 200, E.out, (k) => {
      this.y = y0 + 36 * k;
      this.apply();
      t.style.opacity = String(1 - k);
    });
    this.host.answer("skip", true);
  }

  /** Called after the host puts a rewound card back on top: it comes back from where it went. */
  async enter(from: Answer) {
    this.busy = true;
    const tk = this.cancel();
    this.overlay(null, 0, false);
    const fx = from === "right" ? STAGE_W * 1.1 : from === "left" ? -STAGE_W * 1.1 : 0;
    const fy = from === "up" ? -STAGE_H : from === "down" ? STAGE_H : from === "skip" ? 36 : 0;
    this.x = fx;
    this.y = fy;
    this.r = 0;
    this.apply();
    await spring(
      [fx, fy],
      ([x, y]) => {
        this.x = x;
        this.y = y;
        this.apply();
      },
      this.host.reduce(),
      tk,
      300,
      30,
    );
    this.busy = false;
    this.rebase();
  }

  /** The self-play: a finger drags the card past the line, holds, and lets go. */
  async demo(dir: Dir) {
    if (this.busy || this.g || !this.top()) return false;
    const tk = this.cancel();
    const t = this.top();
    if (!t) return false;
    const target: Record<Dir, [number, number]> = { right: [170, -14], left: [-170, -10], up: [10, -165], down: [-6, 165] };
    const [txx, tyy] = target[dir];
    // The stage starts 120 px down the screen; the finger rests a little below the card's middle.
    const gx = 16 + STAGE_W / 2 + (dir === "up" || dir === "down" ? 0 : -40);
    const gy = 120 + STAGE_H * 0.58;
    t.setAttribute("data-held", "");
    this.touch(gx, gy, true);
    const ok = await tween(
      950,
      E.inout,
      (k) => {
        this.paint(txx * k, tyy * k, 0.6);
        this.touch(gx + txx * k, gy + tyy * k, true);
      },
      tk,
    );
    if (!ok || this.g) {
      this.touch(0, 0, false);
      if (!this.g) t.removeAttribute("data-held");
      return false;
    }
    await wait(240);
    this.touch(gx + txx, gy + tyy, false);
    t.removeAttribute("data-held");
    if (tk.stop || this.g) return false;
    await this.commit(
      dir,
      dir === "right" ? 1.2 : dir === "left" ? -1.2 : 0,
      dir === "up" ? -1.2 : dir === "down" ? 1.2 : 0,
      false,
    );
    return true;
  }

  /** Stops the self-play's motion where it is and lets the card come back. */
  release() {
    this.touch(0, 0, false);
    if (this.busy || this.g) return;
    this.top()?.removeAttribute("data-held");
    if (this.x || this.y) void this.springBack();
    else this.cancel();
  }

  /** Fades the whole stack out and back, for the self-play's loop back to card 1. */
  async fade(out: boolean) {
    const st = this.host.stage();
    if (!st) return;
    await tween(out ? 260 : 420, E.out, (k) => {
      const v = out ? 1 - k : k;
      st.style.opacity = String(v);
      st.style.transform = `translateY(${(1 - v) * 14}px)`;
    });
    if (!out) {
      st.style.opacity = "";
      st.style.transform = "";
    }
  }
}
