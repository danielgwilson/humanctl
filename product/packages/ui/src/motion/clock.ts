// One clock for every part of a motion (lib/hub-motion-page.ts:84-104): the animations stay paused and a frame
// loop sets their time, so a card's edge, its ground and the parts travelling in it never drift a frame apart.
// Parts can join while it runs (add); run resolves when the longest has ended. No timer recurs: the loop stops.

export interface Clock {
  add: (a: Animation) => Animation;
  /** Milliseconds since the clock started. */
  time: () => number;
  run: () => Promise<void>;
  cancel: () => void;
}

export function clock(): Clock {
  let anims: Animation[] = [];
  let t = 0;
  let stopped = false;
  let looping = false;
  let waiting: Array<() => void> = [];
  const end = (): void => {
    looping = false;
    const w = waiting;
    waiting = [];
    for (const f of w) f();
  };
  return {
    add: (a) => {
      a.pause();
      a.currentTime = t;
      anims.push(a);
      return a;
    },
    time: () => t,
    run: () => new Promise((done) => {
      waiting.push(done);
      if (looping) return;
      looping = true;
      let t0: number | null = null;
      const step = (now: number): void => {
        if (stopped) return end();
        if (t0 === null) t0 = now - t;
        t = now - t0;
        let last = 0;
        for (const a of anims) {
          const e = Number(a.effect?.getComputedTiming().endTime ?? 0);
          last = Math.max(last, e);
          a.currentTime = Math.min(e, t);
        }
        if (t < last) requestAnimationFrame(step);
        else end();
      };
      requestAnimationFrame(step);
    }),
    cancel: () => {
      stopped = true;
      for (const a of anims) a.cancel();
      anims = [];
    },
  };
}
