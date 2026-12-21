// The board's screen: its bar, the progress line, the card stack, the controls under it and the drawer, as one
// column on a phone and as a centered column with the details beside it on a laptop (board.template.html:441-446
// .pd; lib/hub-taste-host.ts:103-162). Not one of the registry contract's first items: the board needs a frame as
// the feed does (feed-shell), and a screen may not draw its own.
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useTapTarget } from '../primitives/tap-target';

export interface BoardShellProps {
  /** Board, reader and card under a press. An update may replace the target before release. */
  subject?: string;
  /** A NavBar variant="board". */
  bar: ReactNode;
  /** A ProgressBar variant="board". */
  progress: ReactNode;
  /** A BoardCard. */
  stage: ReactNode;
  /** BoardControls. */
  controls: ReactNode;
  /** BoardDetails. */
  details?: ReactNode;
  /** The tab rail from 900 px (a TabBar); the board's back item hides there, as the rail is the way back. */
  rail?: ReactNode;
  /** The details panel is open beside the card (from 1000 px): the column makes room for it. */
  panelOpen?: boolean;
  /** Inside a frame (the catalog) the board fills its parent instead of the window. */
  contained?: boolean;
  /** Drawn over the board and fixed to the window: a pin's note bar (BoardPinNote). */
  overlay?: ReactNode;
  /** The top card's picture is wider than tall: the column grows to show it near full size (lib/hub-taste-host.ts:120-124). */
  land?: boolean;
  /** On a stint of the run across boards: the section's name under the progress line, after Up next's play mark
   *  (lib/hub-run-host.ts:56-62). */
  section?: string;
  /** Recording and transcription status under the progress line (TalkReport). */
  talk?: ReactNode;
  /** Over the top of the stage: the prediction after an answer (BoardSlip). */
  slip?: ReactNode;
}

export function BoardShell({ subject, bar, progress, stage, controls, details, rail, panelOpen = false, contained = false, overlay, land = false, section, talk, slip }: BoardShellProps): ReactElement {
  // Disable window scrolling on the board so dragging down cannot trigger Chrome’s pull-to-refresh.
  useEffect(() => {
    if (contained) return undefined;
    const root = document.documentElement;
    root.classList.add('has-board');
    return () => root.classList.remove('has-board');
  }, [contained]);
  const tap = useTapTarget((target) => {
    const control = target.closest('button, a, summary, [role="button"], [data-slot="board-card"]');
    return control ? { control, meaning: subject ?? '' } : null;
  });
  return (
    <section {...(contained ? {} : tap)} data-slot="board-shell" aria-label="Board" className={cn('board-shell', contained ? 'absolute' : 'fixed', panelOpen && 'is-panel-open', land && 'is-land')}>
      {bar}
      {progress}
      {section ? (
        <div className="board-run-line" aria-label={`Up next, section: ${section}`}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 1.3v9.4l8-4.7Z" fill="currentColor" /></svg>
          <span>{section}</span>
        </div>
      ) : null}
      {talk}
      {slip ? <div className="board-slip-at">{slip}</div> : null}
      {stage}
      {controls}
      {details}
      {rail ? <div className="board-rail">{rail}</div> : null}
      {overlay}
    </section>
  );
}
