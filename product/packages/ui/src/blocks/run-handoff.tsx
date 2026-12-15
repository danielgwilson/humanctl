// At the end of a stint, summarize the completed section, answer count and any completed board.
// Up next shows the next board, section, remaining cards and a Continue button. A finished board
// also offers “See how this board went”. Reserve the layout and disable Continue while waiting for
// the server. Show completion when no stints remain or Try again when offline. Animate the handoff
// in three stages, once per transition.
import { useState, type CSSProperties, type ReactElement } from 'react';
import { AvatarTile, type TileHue } from '../ios/avatar-tile';
import { Glyph } from '../icons/glyph';
import { Button } from '../primitives/button';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface RunHandoffAction { label: string; onClick: () => void; disabled?: boolean }

export interface RunHandoffProps {
  /** The section just played and what happened in it: "14 answered · that finishes this board". */
  done: { title: string; sub: string };
  /** What the handoff shows below "Up next". */
  state:
    | { kind: 'wait' }
    | { kind: 'next'; board: { title: string; hue: TileHue; section: string; cards: string }; then: string; note?: string }
    | { kind: 'end'; title: string; text: string }
    | { kind: 'offline' };
  /** The filled button: Continue, Try again, Go through the skipped cards, or Back to Taste. */
  main: RunHandoffAction;
  /** The plain buttons under it: See how this board went, Back to Taste. */
  more: RunHandoffAction[];
  /** Plain buttons over the main one: with nothing left anywhere and this board finished, "See how this board went"
   *  sits above the filled Back to Taste (lib/hub-run-host.ts:283-285). */
  lead?: RunHandoffAction[];
  /** On a laptop the main button shows its key. */
  keyHint?: string;
  /** Rises in three beats: the first draw of this handoff. */
  rise?: boolean;
  /** "Open by itself" counting down (lib/hub-run-host.ts:101-104, :316-326): the button turns plain and a tint fills
   *  it from `from` (0 to 1) over `ms`. Set once per countdown; `key` (its deadline) draws the bar afresh for a new
   *  one, so a running fill is never restarted or rewritten. A bar first drawn with time already gone (the handoff
   *  drawn again mid-count) starts where the count is, as today's runAuto does on a redraw. */
  fill?: { from: number; ms: number; key?: number };
}

/** Set a negative delay equal to the elapsed time when the count appears so the tint animation ends at the deadline. */
function RunHandoffBar({ fill }: { fill: NonNullable<RunHandoffProps['fill']> }): ReactElement {
  const [gone] = useState(() => (fill.key ? Math.min(fill.ms, Math.max(0, fill.ms - (fill.key - Date.now()))) : 0));
  return <i className="run-handoff-bar" aria-hidden="true" style={{ '--from': fill.from.toFixed(3), animationDuration: `${Math.round(fill.ms)}ms`, ...(gone >= 1 ? { animationDelay: `${-Math.round(gone)}ms` } : {}) } as CSSProperties} />;
}

export function RunHandoff({ done, state, main, more, lead = [], keyHint, rise = false, fill }: RunHandoffProps): ReactElement {
  const heading = state.kind === 'end' ? state.title : state.kind === 'offline' ? 'Can not reach humanctl' : 'Up next';
  return (
    <div data-slot="run-handoff" className="run-handoff">
      <div className={cn('run-handoff-in', rise && 'is-in')}>
      <div className="run-handoff-done" style={{ '--i': 0 } as CSSProperties}>
        <span className="run-handoff-check"><Glyph name="check" className="run-handoff-check-g" /></span>
        <b>{done.title}</b>
        <span className="run-handoff-sub">{done.sub}</span>
      </div>
      <h2 className="run-handoff-h" style={{ '--i': 1 } as CSSProperties}>{heading}</h2>
      <div className="run-handoff-body" style={{ '--i': 2 } as CSSProperties}>
        {state.kind === 'next' && state.note ? <p className="run-handoff-then">{state.note}</p> : null}
        {state.kind === 'next' ? (
          <div className="run-handoff-card">
            <AvatarTile mark="board" hue={state.board.hue} />
            <div className="min-w-0">
              <b className="run-handoff-t">{state.board.title}</b>
              <span className="run-handoff-s">{state.board.section}</span>
              <i className="run-handoff-n">{state.board.cards}</i>
            </div>
          </div>
        ) : null}
        {state.kind === 'wait' ? <div className="run-handoff-card is-wait" aria-hidden="true" /> : null}
        {state.kind === 'next' || state.kind === 'wait' ? <p className="run-handoff-then">{state.kind === 'next' ? state.then : ''}</p> : null}
        {state.kind === 'end' ? <p className="run-handoff-p">{state.text}</p> : null}
        {state.kind === 'offline' ? <p className="run-handoff-p">Your answers are saved on this device and go up when it is back.</p> : null}
      </div>
      <div className={cn('run-handoff-act', fill && 'is-auto')} style={{ '--i': 3 } as CSSProperties}>
        {lead.map((m) => (
          <Pressable key={m.label} type="button" className="run-handoff-alt" onClick={m.onClick}>{m.label}</Pressable>
        ))}
        <Button variant={fill ? 'gray' : 'fill'} width="full" clip={Boolean(fill)} onClick={main.onClick} {...(main.disabled ? { disabled: true } : {})} {...(keyHint ? { shortcut: 'Enter' } : {})}>
          {fill ? <RunHandoffBar key={fill.key ?? 0} fill={fill} /> : null}
          <span className="run-handoff-label">{main.label}</span>
          {keyHint ? <kbd className="run-handoff-kbd">{keyHint}</kbd> : null}
        </Button>
        {more.map((m) => (
          <Pressable key={m.label} type="button" className="run-handoff-alt" onClick={m.onClick}>{m.label}</Pressable>
        ))}
      </div>
      </div>
    </div>
  );
}
