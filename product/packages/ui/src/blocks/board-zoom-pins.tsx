// Draw pins over the full-screen picture using the MediaViewer layer. Tap a pin for its note or hold to move it.
// When placement is active, a tap on the picture drops a pin. Drags and holds leave the picture unchanged.
// A press on this layer prevents drag-to-close. Done, Escape, F and the bar can still close the viewer.
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { BoardPins, pinTapSpot, usePinHold, type BoardPinDrop, type BoardPinMark } from './board-pins';

export interface BoardZoomPinsProps {
  /** The viewer's picture. */
  image: RefObject<HTMLImageElement | null>;
  marks: BoardPinMark[];
  /** The pin whose note is open. */
  active?: number;
  /** "Pin a comment" is on: the next tap on the picture drops a pin. */
  placing?: boolean;
  onOpen: (n: number) => void;
  onDrop: (d: BoardPinDrop) => void;
  /** The open pin's note bar, drawn over the viewer. */
  note?: ReactNode;
}

export function BoardZoomPins({ image, marks, active, placing = false, onOpen, onDrop, note }: BoardZoomPinsProps): ReactElement {
  // Keep the note outside the transformed picture so it stays fixed to the screen.
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => { setHost(image.current?.closest('[data-slot="media-viewer"]') ?? null); }, [image]);
  const hold = usePinHold({ image, enabled: true, marks, onDrop });
  const press = useRef<{ id: number; pin: number; x: number; y: number } | null>(null);
  // What the layer draws: the stored pins, the one in the hand where the finger is, and a new one under it.
  const live = hold.live;
  const shown: BoardPinMark[] = !live ? marks
    : live.n === null ? [...marks, { n: marks.reduce((m, p) => Math.max(m, p.n), 0) + 1, x: live.x, y: live.y, text: '' }]
      : marks.map((p) => (p.n === live.n ? { ...p, x: live.x, y: live.y } : p));
  const heldPin = live ? (live.n ?? shown[shown.length - 1]?.n) : undefined;
  const down = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button > 0) return;
    hold.handlers.onPointerDown(e);
    const mk = e.target instanceof Element ? e.target.closest<HTMLElement>('.pin') : null;
    press.current = { id: e.pointerId, pin: mk ? Number(mk.dataset.n) : 0, x: e.clientX, y: e.clientY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
  };
  const end = (e: PointerEvent<HTMLDivElement>): void => {
    if (hold.active()) {
      if (e.type === 'pointerup') hold.handlers.onPointerUp(e);
      else hold.handlers.onPointerCancel(e);
      press.current = null;
      return;
    }
    hold.handlers.onPointerCancel(e);
    const p = press.current;
    press.current = null;
    // A tap on a pin opens its note.
    if (e.type !== 'pointerup' || !p || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 8) return;
    if (p.pin) onOpen(p.pin);
    else if (placing) {
      const at = pinTapSpot(image.current, e);
      if (at) onDrop(at);
    }
  };
  return (
    <>
      <div data-slot="board-zoom-pins" className={placing ? 'zoom-pins is-placing' : 'zoom-pins'} onPointerDown={down} onPointerMove={(e) => hold.handlers.onPointerMove(e)} onPointerUp={end} onPointerCancel={end}>
        <BoardPins image={image} marks={shown} focusable placing={placing} onOpen={onOpen} {...(active ? { active } : {})} {...(heldPin ? { held: heldPin } : {})} />
      </div>
      {note ? (host ? createPortal(note, host) : null) : null}
    </>
  );
}
