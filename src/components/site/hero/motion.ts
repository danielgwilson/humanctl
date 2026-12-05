/*
 * The hero phone's two motions, ported from the app (packages/ui/src/motion/settle.ts and the Live mock's grow):
 * an answer settles in place, and a post grows open from its row. The phone's screen is laid out at 440 x 956 and
 * drawn smaller with CSS zoom, so on-screen boxes are divided by the screen's scale before they become CSS px.
 */

export const CURVE = "cubic-bezier(.32,.72,0,1)";
const EASE_OUT = "cubic-bezier(0,0,.58,1)";
const SCREEN_W = 440;
const SCREEN_H = 956;
/** Where an open post starts: the status bar (54) and the nav bar (44). */
const POST_TOP = 98;

/** The tapped button takes the row, the other folds away (settle.ts TAKE, FILL, FOLD_FADE). */
const TAKE = 260;
const FILL = 160;
const FOLD_FADE = 150;
/** Then the row comes down to the settled line while the held button fades (settle.ts LAND, HELD_OUT). */
const LAND = 320;
const HELD_OUT_DELAY = 50;
const HELD_OUT = 200;
const LINE_H = 20;
/** A post grows from its row in 380 ms (the app's duration.grow). */
export const GROW = 380;

const scaleOf = (screen: HTMLElement) => screen.getBoundingClientRect().width / SCREEN_W || 1;

/** Plays the settle on the question's button row. Resolves when the row is down to the settled line's height. */
export async function settle(screen: HTMLElement, zone: HTMLElement, chosen: number): Promise<void> {
  const k = scaleOf(screen);
  const btns = [...zone.querySelectorAll<HTMLElement>(":scope > button")];
  const A = zone.getBoundingClientRect();
  const R = btns.map((b) => b.getBoundingClientRect());
  const W = A.width / k;
  const H = A.height / k;
  const tint = getComputedStyle(screen).getPropertyValue("--a-tint-fill").trim() || "#5856d6";
  Object.assign(zone.style, { position: "relative", height: `${H}px`, overflow: "visible" });
  btns.forEach((b, i) => {
    const r = R[i];
    if (!r) return;
    Object.assign(b.style, {
      position: "absolute",
      left: `${(r.left - A.left) / k}px`,
      top: "0px",
      width: `${r.width / k}px`,
      height: `${r.height / k}px`,
    });
  });
  const held = btns[chosen];
  const runs: Animation[] = [];
  btns.forEach((b, i) => {
    const r = R[i];
    if (!r) return;
    const x = (r.left - A.left) / k;
    const w = r.width / k;
    if (i === chosen) {
      runs.push(
        b.animate([{ left: `${x}px`, width: `${w}px` }, { left: "0px", width: `${W}px` }], {
          duration: TAKE,
          easing: CURVE,
          fill: "both",
        }),
      );
      runs.push(
        b.animate([{ backgroundColor: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color }, { backgroundColor: tint, color: "#fff" }], {
          duration: FILL,
          easing: EASE_OUT,
          fill: "both",
        }),
      );
    } else {
      runs.push(
        b.animate([{ left: `${x}px`, width: `${w}px` }, { left: `${i < chosen ? 0 : W}px`, width: "0px" }], {
          duration: TAKE,
          easing: CURVE,
          fill: "both",
        }),
      );
      runs.push(b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FOLD_FADE, easing: EASE_OUT, fill: "both" }));
    }
  });
  await Promise.all(runs.map((a) => a.finished));
  zone.style.overflow = "hidden";
  const land = zone.animate([{ height: `${H}px` }, { height: `${LINE_H}px` }], { duration: LAND, easing: CURVE, fill: "both" });
  held?.animate([{ opacity: 1 }, { opacity: 0 }], { delay: HELD_OUT_DELAY, duration: HELD_OUT, easing: EASE_OUT, fill: "both" });
  await land.finished;
}

/**
 * Grows the open post from its row (opening) or shrinks it back (closing). The post view is clipped to the row's
 * box and the clip grows to the whole screen; its content travels from the row's place; the feed behind dims.
 */
export async function grow(
  screen: HTMLElement,
  row: HTMLElement,
  view: HTMLElement,
  inner: HTMLElement,
  feed: HTMLElement,
  opening: boolean,
): Promise<void> {
  const k = scaleOf(screen);
  const S = screen.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  const top = Math.max(54, (r.top - S.top) / k);
  const bot = Math.min(SCREEN_H, (r.bottom - S.top) / k);
  const box = `inset(${top}px 0px ${SCREEN_H - bot}px 0px round 16px)`;
  const full = "inset(0px 0px 0px 0px round 0px)";
  const o: KeyframeAnimationOptions = { duration: GROW, easing: CURVE, fill: "both" };
  const pair = <T,>(a: T, b: T): [T, T] => (opening ? [a, b] : [b, a]);
  const runs = [
    view.animate(pair({ clipPath: box }, { clipPath: full }), o),
    inner.animate(pair({ transform: `translateY(${top - POST_TOP}px)` }, { transform: "none" }), o),
    feed.animate(pair({ opacity: 1, transform: "none" }, { opacity: 0.3, transform: "scale(.96)" }), o),
  ];
  await Promise.all(runs.map((a) => a.finished));
  // Opening: the view is at rest at full size, so the motion can go. Closing: the view holds its last frame
  // (the row's box) until React removes it, so it never flashes back to full size.
  if (opening) runs.forEach((a) => a.cancel());
  else runs[2]?.cancel();
}
