// A toast: one line at the foot of the screen, with an optional button, that rises in and leaves on its own
// (lib/hub-page.ts:262-266, :761-766; its width lib/hub-tools-page.ts:58-63). Over an open post it sits higher,
// clear of the answer strip (:265); from 900 px it sits near the bottom (:297). A screen reader hears it.
import { useRef, type ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface ToastProps {
  /** The line; null hides the toast (it fades out with the last line it showed). */
  message: string | null;
  /** A button after the line ("Undo", "Show"). */
  action?: { label: string; onPress: () => void };
  /** An open post is on screen: the toast sits above its answer strip. */
  raised?: boolean;
  /** Inside a frame (the catalog) it sits in its parent instead of the window. */
  contained?: boolean;
}

export function Toast({ message, action, raised = false, contained = false }: ToastProps): ReactElement {
  const last = useRef<{ message: string; action?: ToastProps['action'] } | null>(null);
  if (message) last.current = { message, ...(action ? { action } : {}) };
  const shown = last.current;
  return (
    <div data-slot="toast" role="status" className={cn('toast squircle type-subheadline', message && 'is-on', raised && 'is-raised', contained && 'is-contained')}>
      {shown ? <span className="toast-text">{shown.message}</span> : null}
      {shown?.action ? (
        <Pressable type="button" tabIndex={message ? 0 : -1} onClick={shown.action.onPress} className="toast-action type-subheadline-emphasized">
          {shown.action.label}
        </Pressable>
      ) : null}
    </div>
  );
}
