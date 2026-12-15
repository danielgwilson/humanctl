// A tap expands a post from its row and the back button shrinks it into place. Keyboard, link and history
// navigation open and close it in place. Reduce Motion and folded snoozed rows use a fade.
// The animation lives in @humanctl/ui/motion/grow.
import { fadeScreen, growPost, growRow, type GrowRun } from '@humanctl/ui/motion/grow';
import { lastInput, lastPressed, reducedMotion } from '@humanctl/ui/motion/input';

/** The post a tap in the feed is opening. */
let tapped: string | null = null;
let run: GrowRun | null = null;
/** A close is on its way out through the history: a second tap must not go back twice. */
let leaving = false;

/** Notes the row a feed tap or click opens; a key press opens in place. */
export const markGrow = (key: string): void => {
  tapped = lastInput() === 'pointer' ? key : null;
};

const rowOf = (key: string): Element | null => document.querySelector(`[data-slot="feed-shell"] [data-slot="post-card"][data-variant="row"][data-id="${CSS.escape(key)}"]`);
const feedEl = (): HTMLElement | null => document.querySelector('[data-slot="feed-shell"] > main');
const tabsEl = (): HTMLElement | null => document.querySelector('[data-slot="tab-bar"]');

function release(): void {
  run?.release();
  run = null;
}

/** The post screen has just opened (a layout effect, before the first paint). */
export function growOpen(screen: HTMLElement | null, key: string): void {
  const mine = tapped === key;
  tapped = null;
  release();
  leaving = false;
  if (!mine || !screen) return;
  const row = growRow(rowOf(key));
  const motion = reducedMotion() || !row ? fadeScreen(screen, true) : growPost({ row, screen, opening: true, feed: feedEl(), tabs: tabsEl() });
  // The answer buttons can appear under the same finger that opened this post.
  // Give them pointer input only after they appear. A replacement or Back can
  // release the motion early, including the shorter Reduce Motion fade.
  screen.dataset.choicesEntering = '';
  const r: GrowRun = {
    done: motion.done,
    release() {
      delete screen.dataset.choicesEntering;
      motion.release();
    },
  };
  run = r;
  void r.done.then(() => {
    if (run === r) release();
  });
}

/**
 * The back button: plays the shrink, then leaves through the history (leave). Any other close (Escape, the browser's
 * back, a key) leaves at once, and so does a tap while a motion is still playing.
 */
export function growClose(screen: HTMLElement | null, key: string | undefined, leave: () => void): void {
  if (leaving) return;
  const go = (): void => {
    leaving = true;
    leave();
  };
  if (run) {
    release();
    go();
    return;
  }
  const pressed = lastPressed();
  const back = pressed instanceof Element && pressed.closest('[data-slot="nav-bar"]');
  if (!screen || !key || lastInput() !== 'pointer' || !back) {
    go();
    return;
  }
  const row = reducedMotion() ? null : growRow(rowOf(key));
  // Read further down, the shared parts are off screen: the open post fades as its card shrinks.
  const scroller = screen.querySelector(':scope > div');
  const parts = !scroller || scroller.scrollTop <= 4;
  const r = row ? growPost({ row, screen, opening: false, parts, feed: feedEl(), tabs: tabsEl() }) : fadeScreen(screen, false);
  run = r;
  void r.done.then(() => {
    if (run === r) go();
  });
}

/** The post screen has closed (a layout effect, before the first paint): the frames the motion held let go. */
export function growClosed(): void {
  release();
  leaving = false;
}
