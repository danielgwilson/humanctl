// Replace AnswerButtons with the same layout during the animation in motion/settle.ts. The chosen button
// fills the row as the others fold away. When the server accepts the answer, show the summary and draw
// its check mark. A refusal ends the animation and restores the buttons below a toast. Screen readers
// announce the selected option while sending, then “Answer sent”.
import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { Button } from '../primitives/button';
import { cn } from '../lib/cn';
import type { ChoicesBlock } from '../lib/post-types';
import { settleStart, type Settle } from '../motion/settle';
import { SettledAnswer } from './settled-answer';

export interface AnswerSettleProps {
  block: ChoicesBlock;
  /** The tapped option. */
  chosen: string;
  /** null while the answer is on its way; true once the server holds it; false when it was refused. */
  landed: boolean | null;
  /** The motion has played (or the answer was refused): the page draws the post as it is now. */
  onDone: () => void;
  /** Drawn at rest with no motion, held or landed (the catalog). */
  still?: boolean;
}

export function AnswerSettle({ block, chosen, landed, onDone, still = false }: AnswerSettleProps): ReactElement {
  const zone = useRef<HTMLDivElement>(null);
  const run = useRef<Settle | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const opts = block.options;
  const two = opts.length === 2;
  const label = opts.find((o) => o.id === chosen)?.label ?? chosen;
  const line = `You chose ${label}`;
  useLayoutEffect(() => {
    const z = zone.current;
    if (!z || still) return undefined;
    run.current = settleStart(z, opts.findIndex((o) => o.id === chosen));
    return () => {
      run.current?.release();
      run.current = null;
    };
    // The motion starts once, from the buttons as they were tapped.
  }, []);
  useEffect(() => {
    if (still) return;
    if (landed === false) done.current();
    else if (landed === true) void run.current?.land().then(() => done.current());
  }, [landed, still]);
  if (still) {
    return (
      <div data-slot="answer-settle">
        {landed ? <SettledAnswer settled={{ text: line, checked: true }} /> : <div className="mt-12 grid"><Button variant="fill">{label}</Button></div>}
      </div>
    );
  }
  return (
    <div data-slot="answer-settle">
      <div ref={zone} inert className={cn('answer-settle-zone mt-12 grid gap-8', two ? 'grid-cols-2' : 'grid-cols-1')}>
        {opts.map((o, i) => (
          <Button key={o.id} variant={(block.recommended ? o.id === block.recommended : i === 0 && two) ? 'fill' : 'gray'}>
            {o.label}
          </Button>
        ))}
        <SettledAnswer settled={{ text: line, checked: true }} />
      </div>
      <span role="status" className="sr-only">{landed ? 'Answer sent' : `Sending ${label}`}</span>
    </div>
  );
}
