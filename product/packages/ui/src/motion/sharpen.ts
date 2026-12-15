// Sharpen a new image over a 16 px wide preview in 320 ms. Without a preview or with Reduce Motion,
// fade in over 220 ms. Apply an ease-out curve with inline styles and clear them at the end. Animating
// the image directly can leave its rounded edges rasterized differently even after cancellation.
// Keep data-sharpening set during the transition so screenshot tests can wait for completion.
import { motionTokens } from '../tokens/values';
import { reducedMotion } from './input';

/** blur(12px) to none with a slight shrink, lib/hub-load-page.ts:136. */
const SHARPEN_MS = 320;
const BLUR_PX = 12;
const GROW = 1.08;
/** Without a copy, or the copy under Reduce Motion: opacity from 0 (or .4 over a copy), lib/hub-load-page.ts:137. */
const FADE_MS = 220;

/** A CSS cubic-bezier as a function of the time from 0 to 1, as a browser eases a transition. */
function curve([x1 = 0, y1 = 0, x2 = 1, y2 = 1]: readonly number[]): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (u: number): number => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number): number => ((ay * u + by) * u + cy) * u;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // x(u) rises from 0 to 1, so halving finds the u whose x is t.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i += 1) {
      const u = (lo + hi) / 2;
      if (sx(u) < t) lo = u;
      else hi = u;
    }
    return sy((lo + hi) / 2);
  };
}
const easeOut = curve(motionTokens.easing.easeOut);

/** Plays on the loaded image; resolves when it is done, so the copy behind it can go. */
export function sharpen(img: HTMLImageElement, fromCopy: boolean): Promise<void> {
  const blur = fromCopy && !reducedMotion();
  const ms = blur ? SHARPEN_MS : FADE_MS;
  const from = fromCopy ? 0.4 : 0;
  const draw = (k: number): void => {
    if (blur) {
      img.style.filter = `blur(${((1 - k) * BLUR_PX).toFixed(2)}px)`;
      img.style.transform = `scale(${(GROW - (GROW - 1) * k).toFixed(4)})`;
    } else img.style.opacity = (from + (1 - from) * k).toFixed(3);
  };
  img.dataset.sharpening = '';
  draw(0);
  return new Promise((done) => {
    let t0 = 0;
    const step = (now: number): void => {
      if (!t0) t0 = now;
      const t = (now - t0) / ms;
      if (t < 1) {
        draw(easeOut(t));
        requestAnimationFrame(step);
        return;
      }
      // Done: the picture is left exactly as one that never faded.
      for (const prop of ['opacity', 'filter', 'transform']) img.style.removeProperty(prop);
      delete img.dataset.sharpening;
      done();
    };
    requestAnimationFrame(step);
  });
}
