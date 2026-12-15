// Under the card: the last answer's line, the row of round controls (Rewind, the answers, Skip) and a word under
// each (board.template.html:593-651 .pd-last, .pd-ctl, .pd-legend; four answers :611-618). While a card is held,
// the matching control fills in its color and the others fade. Where there is a mouse, a key cap sits over each
// word (lib/hub-taste-host.ts:198-206).
import type { CSSProperties, ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';
import { ANSWER_COLOR, type BoardAnswer, type BoardDir, type BoardTone } from '../lib/board-types';
import { AnswerMark } from './board-answer';
import type { BoardDrag } from './board-card';

export interface BoardControlsProps {
  answers: BoardAnswer[];
  onAnswer: (dir: BoardDir) => void;
  onRewind: () => void;
  onSkip: () => void;
  /** Show the last answer in its color or a hint. Supply parts for color-coded answer directions.
   *  An optional action button follows the text, such as Retry for an unsaved vote. */
  last?: { text: string; tone?: BoardTone; parts?: Array<{ text: string; tone: BoardTone }>; action?: { label: string; onPress: () => void } };
  /** The held card's state, from BoardCard. */
  drag?: BoardDrag;
  /** Nothing to rewind to. */
  canRewind?: boolean;
  /** The next history step, e.g. "Undo #5". Omit when Rewind just browses to the previous card. */
  rewindLabel?: string;
  /** The round is over: only Rewind stays (board.template.html:628). */
  ended?: boolean;
  /** On an answered card the horizontal arrows browse. Right still skips, left never undoes. */
  answered?: boolean;
}

const ORDER_THREE: BoardDir[] = ['left', 'up', 'right'];
const ORDER_FOUR: BoardDir[] = ['left', 'down', 'up', 'right'];
const ORDER_THREE_DOWN: BoardDir[] = ['left', 'down', 'right'];
const KEY: Record<BoardDir | 'rewind' | 'skip', string> = { rewind: 'Z', skip: 'S', left: '←', right: '→', up: '↑', down: '↓' };
const SHORTCUT: Record<BoardDir | 'rewind' | 'skip', string> = { rewind: 'z', skip: 's', left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };

export function BoardControls({ answers, onAnswer, onRewind, onSkip, last, drag, canRewind = true, rewindLabel, ended = false, answered = false }: BoardControlsProps): ReactElement {
  // With no history on an answered card the two actions are identical. Never point an arrow at Undo.
  const previous = answered && !rewindLabel && canRewind;
  const capOf = (k: BoardDir | 'rewind' | 'skip'): string => {
    if (!answered) return KEY[k];
    if (k === 'rewind') return previous ? KEY.left : KEY.rewind;
    return k === 'skip' ? KEY.right : '';
  };
  const shortcutOf = (k: BoardDir | 'rewind' | 'skip'): string | undefined => {
    if (!answered) return SHORTCUT[k];
    if (k === 'rewind') return previous ? `${SHORTCUT.rewind} ${SHORTCUT.left}` : SHORTCUT.rewind;
    return k === 'skip' ? `${SHORTCUT.skip} ${SHORTCUT.right}` : undefined;
  };
  const byDir = new Map(answers.map((a) => [a.dir, a]));
  // A three-answer card on a four-answer board answers left, down and right: five across at a three-answer
  // board's sizes, the middle answer in the middle, no empty slot (board.template.html:620-627 .is-three).
  const four = byDir.has('down') && byDir.has('up');
  const order = four ? ORDER_FOUR : byDir.has('down') ? ORDER_THREE_DOWN : ORDER_THREE;
  // The middle answer (up on three, down and up on four) is small; the side answers are large.
  const large = (d: BoardDir): boolean => d === 'left' || d === 'right';
  const cols = order.length + 2;
  const style = { '--cols': cols, '--dp': Math.min(1, drag?.progress ?? 0) } as CSSProperties;
  const slots: Array<{ k: BoardDir | 'rewind' | 'skip'; label: string }> = [
    { k: 'rewind', label: rewindLabel ?? 'Rewind' },
    ...order.map((d) => ({ k: d, label: byDir.get(d)?.label ?? '' })),
    { k: 'skip', label: 'Skip' },
  ];
  return (
    <div data-slot="board-controls" className={cn('board-controls', four && 'is-four')} data-drag={drag?.dir ?? ''} data-ended={ended ? '' : undefined} style={style}>
      <p key={last?.text ?? ''} className={cn('board-controls-last', last?.parts && 'is-dirs', last?.text && 'is-in')} style={last?.tone ? ({ '--c': ANSWER_COLOR[last.tone] } as CSSProperties) : undefined} data-tone={last?.tone ? '' : undefined}>
        {last?.parts ? last.parts.map((p) => <b key={p.text} style={{ '--c': ANSWER_COLOR[p.tone] } as CSSProperties}>{p.text}</b>) : (last?.text ?? '')}
        {last?.action ? <Pressable type="button" className="board-controls-action" onClick={last.action.onPress}>{last.action.label}</Pressable> : null}
      </p>
      <div className="board-controls-row" role="group" aria-label="Answers">
        {slots.map(({ k, label }) => {
          if (k === 'rewind' || k === 'skip') {
            return (
              <Pressable
                key={k}
                type="button"
                aria-label={k === 'rewind' && label !== 'Rewind' ? `Rewind. ${label}` : label}
                aria-keyshortcuts={shortcutOf(k)}
                disabled={k === 'rewind' ? !canRewind : ended}
                data-skip={k === 'skip' ? '' : undefined}
                onClick={k === 'rewind' ? onRewind : onSkip}
                className="board-control is-small transition-board-control"
              >
                <Glyph name={k === 'rewind' ? 'rewind' : 'skip'} className="board-control-glyph" />
              </Pressable>
            );
          }
          const a = byDir.get(k);
          if (!a) return <span key={k} aria-hidden="true" />;
          return (
            <Pressable
              key={k}
              type="button"
              aria-label={a.label}
              aria-keyshortcuts={shortcutOf(k)}
              disabled={ended}
              data-dir={k}
              data-on={drag?.dir === k ? '' : undefined}
              data-armed={drag?.dir === k && drag.armed ? '' : undefined}
              onClick={() => onAnswer(k)}
              style={{ '--c': ANSWER_COLOR[a.tone] } as CSSProperties}
              className={cn('board-control transition-board-control', large(k) ? 'is-large' : 'is-small')}
            >
              <AnswerMark answer={a} className="board-control-glyph" />
            </Pressable>
          );
        })}
      </div>
      <div className="board-controls-legend" aria-hidden="true">
        {slots.map(({ k, label }) => (
          <span key={k} data-key={capOf(k)}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
