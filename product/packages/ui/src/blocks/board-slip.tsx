// The prediction after an answer, with that setting on (board.template.html:713-721 CSS, :3674-3694 dSlip): a slip
// that turns over at the top of the stage, saying what the agent predicted, in that answer's color, how it compares
// ("Same as you", "One answer away", "Missed"), and its reason when there is one. It never takes a touch; the next
// card is already in play under it. The owner shows it for 1.8 s, then turns it back.
import { useEffect, useState, type CSSProperties, type ReactElement, type TransitionEvent } from 'react';
import { cn } from '../lib/cn';
import { ANSWER_COLOR, type BoardTone } from '../lib/board-types';

export interface BoardSlipProps {
  /** "Claude". */
  agent: string;
  /** The predicted answer and its tone. */
  answer: { label: string; tone?: BoardTone };
  /** "Same as you", "One answer away" or "Missed". */
  word: string;
  why?: string;
  /** Two or more agents predicted: a line each after the first (engine dSlip :3683-3691); the owner then sends no
   *  reason, as the engine shows one only with one line. */
  more?: Array<{ agent: string; answer: { label: string; tone?: BoardTone }; word: string }>;
  /** Turned over (showing); false turns it back. */
  on: boolean;
}

export function BoardSlip({ agent, answer, word, why, more, on }: BoardSlipProps): ReactElement {
  // It turns over a frame after it is drawn, so a new slip (the owner keys each one) plays its turn each time.
  const [shown, setShown] = useState(false);
  // It carries data-entering from the moment it is asked to show until its turn has ended and nothing on it still
  // moves: the turn starts a frame late, so a shot taken on a loaded machine could catch it part way (ui-shots waits).
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    setSettled(false);
    if (!on) { setShown(false); return undefined; }
    const f = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(f);
  }, [on]);
  const onEnd = (e: TransitionEvent<HTMLDivElement>): void => {
    if (shown && e.target === e.currentTarget && e.currentTarget.getAnimations().length === 0) setSettled(true);
  };
  return (
    <div data-slot="board-slip" role="status" className={cn('board-slip', shown && 'is-on')} {...(on && !settled ? { 'data-entering': '' } : {})} onTransitionEnd={onEnd}>
      <span className="board-slip-l1">
        {`${agent} predicted `}
        <b style={answer.tone ? ({ '--c': ANSWER_COLOR[answer.tone] } as CSSProperties) : undefined}>{answer.label}</b>
        <em>{word}</em>
      </span>
      {more?.map((x) => (
        <span key={x.agent} className="board-slip-l1">
          {`${x.agent} predicted `}
          <b style={x.answer.tone ? ({ '--c': ANSWER_COLOR[x.answer.tone] } as CSSProperties) : undefined}>{x.answer.label}</b>
          <em>{x.word}</em>
        </span>
      ))}
      {why ? <span className="board-slip-why">{why}</span> : null}
    </div>
  );
}
