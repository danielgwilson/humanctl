// Track the most recent key or pointer and its target. Taps and clicks can animate, keyboard and
// history actions take effect immediately, and Reduce Motion uses a cross-fade.

let input: 'pointer' | 'key' = 'pointer';
let pressed: EventTarget | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', () => { input = 'key'; }, true);
  document.addEventListener('pointerdown', (e) => { input = 'pointer'; pressed = e.target; }, true);
}

export const lastInput = (): 'pointer' | 'key' => input;
/** What the last pointer pressed. */
export const lastPressed = (): EventTarget | null => pressed;
export const reducedMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A motion plays for a tap or a click, with Reduce Motion off. */
export const motionOn = (): boolean => input === 'pointer' && !reducedMotion();
