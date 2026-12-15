import { createContext, useContext, useRef, type DOMAttributes, type RefObject } from 'react';

export type TapTarget = { control: Element; meaning?: string };
export type TapStart = { root: HTMLElement; pointer: number; touch: boolean; at: TapTarget | null };
export const TapStartContext = createContext<RefObject<TapStart | null> | null>(null);

// An update can send the browser's click to a different control, even if
// touchend goes to the detached original. Compare the controls the browser
// chose. Keep native touch correction. Space on a toggle activates on release.
export function useTapTarget(resolve?: (target: Element) => TapTarget | null): DOMAttributes<HTMLElement> {
  const local = useRef<TapStart | null>(null);
  const start = useContext(TapStartContext) ?? local;
  const space = useRef<TapTarget | null>(null);
  const at = (target: EventTarget): TapTarget | null => resolve && target instanceof Element ? resolve(target) : null;
  const changed = (before: TapTarget | null, now: TapTarget | null): boolean =>
    before?.control !== now?.control || before?.meaning !== now?.meaning;
  return {
    // Space activates on release. Keep focus on a toggle after an intentional
    // press but never reverse a separate change that arrived while it was down.
    onKeyDownCapture(e) {
      if (e.key === ' ' && !e.repeat) space.current = at(e.target);
    },
    onKeyUpCapture(e) {
      if (e.key !== ' ') return;
      const pressed = space.current;
      space.current = null;
      if (pressed && changed(pressed, at(e.target))) e.preventDefault();
    },
    onPointerDownCapture(e) {
      start.current = e.isPrimary && e.button === 0
        ? { root: e.currentTarget, pointer: e.pointerId, touch: e.pointerType === 'touch', at: at(e.target) } : null;
    },
    onPointerCancelCapture(e) {
      if (start.current?.pointer === e.pointerId) start.current = null;
    },
    onClickCapture(e) {
      const pressed = start.current;
      const click = e.nativeEvent;
      if (!pressed || !e.isTrusted || !e.detail || !('pointerId' in click)) return;
      // WebKit follows a touch with a mouse click, with no intervening pointerdown.
      const mouseAfterTouch = pressed.touch && 'pointerType' in click && click.pointerType === 'mouse';
      if (!mouseAfterTouch && click.pointerId !== pressed.pointer) return;
      start.current = null;
      if (pressed.root === e.currentTarget && !changed(pressed.at, at(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
