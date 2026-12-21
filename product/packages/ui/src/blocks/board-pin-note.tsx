// The note field of one pin: a bar at the foot of the window over a clear backdrop that takes the tap that closes
// it (board.template.html:1062-1069 #pd-pin; CSS :906-921; pinEdit :2046-2059, pinClose :2060-2068). It dims
// nothing, so the picture stays in sight while the note is typed. Done, Enter, Escape or a tap anywhere else saves
// and closes it; the trash removes a saved pin. It stays above the on-screen keyboard (pinDock :2071-2075).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';

export interface BoardPinNoteProps {
  /** The marker's number; 0 for a top-level comment, which has no marker. */
  n: number;
  /** The card's number, for the field's name: "Comment on pin 2 of card 11". */
  card: number;
  text: string;
  /** A saved pin can be removed; a new one is dropped by leaving its note empty. */
  saved: boolean;
  /** Saves and closes with what the field holds (empty removes the pin). */
  onDone: (text: string) => void;
  onRemove: () => void;
}

const MAX_HEIGHT = 110;

export function BoardPinNote({ n, card, text, saved, onDone, onRemove }: BoardPinNoteProps): ReactElement {
  const [value, setValue] = useState(text);
  const field = useRef<HTMLTextAreaElement>(null);
  const openedAt = useRef(Date.now());
  const root = useRef<HTMLDivElement>(null);
  const [dock, setDock] = useState(0);
  const done = useRef(false);
  const close = (v: string): void => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  // Focus in the commit itself: the pointerup that opened the bar is still being handled, where iOS lets a page
  // open the keyboard (board.template.html:4044-4050), and no key typed right away is lost.
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    // The touch that opened the bar is still ending. No mouse event or click may follow it: the mousedown a browser
    // makes up after a touch would land on the backdrop and take the focus from the field. So the touchend is
    // cancelled and the field focused again inside it (board.template.html:4044-4050).
    const at = performance.now();
    const onEnd = (e: TouchEvent): void => {
      document.removeEventListener('touchend', onEnd, true);
      if (performance.now() - at > 400) return;
      if (e.cancelable) e.preventDefault();
      field.current?.focus({ preventScroll: true });
    };
    document.addEventListener('touchend', onEnd, { capture: true, passive: false });
    return () => document.removeEventListener('touchend', onEnd, true);
  }, []);
  // The field grows with its note, up to five lines (dGrowPin :2069).
  useLayoutEffect(() => {
    const t = field.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(MAX_HEIGHT, Math.max(44, t.scrollHeight))}px`;
  }, [value]);
  useEffect(() => {
    const vv = window.visualViewport;
    // How far this bar's container ends below the visible bottom. Inside the phone sheet, which already lifts itself
    // by the keyboard (sheet.tsx), that is 0: the keyboard counts once.
    const sync = (): void => {
      const box = root.current;
      setDock(vv && box ? Math.max(0, Math.round(box.getBoundingClientRect().bottom - (vv.offsetTop + vv.height))) : 0);
    };
    sync();
    const watch = root.current && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    if (watch && root.current) watch.observe(root.current);
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    // A phone that is locked or a tab that is left mid-note keeps the note.
    const hide = (): void => { if (document.hidden) close(field.current?.value ?? value); };
    document.addEventListener('visibilitychange', hide);
    return () => {
      watch?.disconnect();
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  return (
    <div
      ref={root}
      data-slot="board-pin-note"
      className="pin-note"
      onClick={(e) => {
        // The click a long press sends after its lift can land here just as the field opens; that one is let go by.
        if (e.target !== e.currentTarget || Date.now() - openedAt.current < 450) return;
        close(value);
      }}
    >
      <div className="pin-note-bar squircle" role="group" aria-label={n ? 'Comment on this spot' : 'Comment on this card'} style={{ bottom: `${dock}px` } as CSSProperties}>
        {n ? <span className="pin-note-n" aria-hidden="true">{n}</span> : null}
        <textarea
          ref={field}
          className="pin-note-field"
          rows={1}
          maxLength={2000}
          enterKeyHint="done"
          autoComplete="off"
          placeholder={n ? 'Comment on this spot' : 'Comment on this card'}
          aria-label={n ? `Comment on pin ${n} of card ${card}` : `Comment on card ${card}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              close(value);
            }
          }}
        />
        {saved ? (
          <Pressable type="button" className="pin-note-remove" aria-label={n ? 'Remove this pin' : 'Remove this comment'} onClick={() => { done.current = true; onRemove(); }}>
            <Glyph name="trash" className="size-glyph" />
          </Pressable>
        ) : null}
        <Pressable type="button" className="pin-note-done" onClick={() => close(value)}>Done</Pressable>
      </div>
    </div>
  );
}
