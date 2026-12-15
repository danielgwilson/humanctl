// The answer to a choices block: one button per option. Two sit side by side; more stack. The recommended
// option is filled in the accent, or the first of two when none is recommended (lib/hub-page.ts:172-180,
// actsHtml :490-499). In the answer strip each button carries its option's description under the label.
// The other ask blocks (review, blocker, question) have no buttons: the post's reply field answers them, with
// Seen beside it (lib/hub-page.ts:649-654); their words are drawn by AskText below.
import type { ReactElement } from 'react';
import { Button } from '../primitives/button';
import { GroupedList } from '../ios/grouped-list';
import { ListRow } from '../ios/list-row';
import { cn } from '../lib/cn';
import type { BlockerBlock, ChoicesBlock, QuestionBlock, ReviewBlock } from '../lib/post-types';
import { richText } from './post-text';

export interface AnswerButtonsProps {
  block: ChoicesBlock;
  onChoose: (optionId: string) => void;
  /** In the answer strip: descriptions show, and the row has no top margin. */
  inStrip?: boolean;
  /** While an answer is on its way: one gray "Sending" button. */
  sending?: boolean;
}

export function AnswerButtons({ block, onChoose, inStrip = false, sending = false }: AnswerButtonsProps): ReactElement {
  if (sending) {
    return (
      <div data-slot="answer-buttons" className={cn('grid gap-8', !inStrip && 'mt-12')}>
        <Button variant="gray" disabled>Sending</Button>
      </div>
    );
  }
  const opts = block.options;
  const two = opts.length === 2;
  // Let the group take a second tap while the post opens. Its buttons
  // still work for keyboard and assistive activation throughout the fade.
  const place = inStrip ? 'in-data-choices-entering:*:pointer-events-none' : 'mt-12';
  return (
    <div data-slot="answer-buttons" role="group" aria-label={block.question} className={cn('grid gap-8', two ? 'grid-cols-2' : 'grid-cols-1', place)}>
      {opts.map((o, i) => {
        const filled = block.recommended ? o.id === block.recommended : i === 0 && two;
        return (
          <Button
            key={o.id}
            variant={filled ? 'fill' : 'gray'}
            shortcut={String(i + 1)}
            detail={inStrip && o.description && o.description !== o.label ? o.description : undefined}
            onClick={() => onChoose(o.id)}
          >
            {o.label}
          </Button>
        );
      })}
    </div>
  );
}

export interface AskTextProps {
  block: ReviewBlock | BlockerBlock | QuestionBlock | ChoicesBlock;
}

/** The words of an ask block: its question as prose, and for a blocker what an answer unblocks. */
export function AskText({ block }: AskTextProps): ReactElement | null {
  // A choices block's question is the post's title on today's page; it names the buttons for assistive tech.
  if (block.type === 'choices') return null;
  const text = block.text;
  return (
    <>
      <p className="mt-4 whitespace-pre-line text-pretty wrap-anywhere">{richText(text)}</p>
      {block.type === 'blocker' && block.unblocks ? (
        <GroupedList>
          <ListRow label="Unblocks" value={block.unblocks} />
        </GroupedList>
      ) : null}
    </>
  );
}
