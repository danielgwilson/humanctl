// The answer said on a held card: its edge washes in the answer's color from the side it moves toward, and a
// round glyph grows in with the answer's word under it; at the commit line both fill solid and pop
// (board.template.html:565-590 .fx, .wash, .bd). Drawn inside the top card by BoardCard.
import type { CSSProperties, ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';
import { ANSWER_COLOR, answerGlyph, type BoardAnswer, type BoardDir } from '../lib/board-types';

export interface BoardAnswerProps {
  answers: BoardAnswer[];
  /** The way the card is moving, or none. */
  dir: BoardDir | null;
  /** How far toward the commit line, 0 to 1.25. */
  progress: number;
  /** Past the commit line: let go and the answer counts. */
  armed: boolean;
  /** How far the card has moved sideways and up, in px, so the badge stays in view (board.template.html:3180-3183). */
  shift?: { x: number; up: number; down: number };
}

/** An answer's mark: a pick's letter ("A") in bold, else its glyph (board.template.html:2906-2910 dGlyph, .gl :562). */
export function AnswerMark({ answer, className }: { answer: Pick<BoardAnswer, 'dir' | 'tone' | 'letter'>; className: string }): ReactElement {
  if (answer.letter) return <i className={cn('answer-letter', className)} aria-hidden="true">{answer.letter}</i>;
  return <Glyph name={answerGlyph(answer)} className={className} />;
}

export function BoardAnswerOverlay({ answers, dir, progress, armed, shift }: BoardAnswerProps): ReactElement {
  const style = {
    '--p': progress,
    '--sx': `${shift?.x ?? 0}px`,
    '--sy': `${shift?.up ?? 0}px`,
    '--sd': `${shift?.down ?? 0}px`,
  } as CSSProperties;
  return (
    <div data-slot="board-answer" data-dir={dir ?? ''} className={cn('answer-fx', armed && 'is-armed')} style={style} aria-hidden="true">
      {answers.map((a) => (
        <div key={a.dir} className={`answer-wash answer-wash-${a.dir}`} style={{ '--c': ANSWER_COLOR[a.tone] } as CSSProperties} />
      ))}
      {answers.map((a) => (
        <div key={`b${a.dir}`} className={`answer-badge answer-badge-${a.dir}`} style={{ '--c': ANSWER_COLOR[a.tone] } as CSSProperties}>
          <span className="answer-badge-disc">
            <AnswerMark answer={a} className="size-answer-glyph" />
          </span>
          <b className="answer-badge-word">{a.label}</b>
        </div>
      ))}
    </div>
  );
}
