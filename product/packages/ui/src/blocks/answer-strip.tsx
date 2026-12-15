// The strip pinned under an open post: the answer buttons with their descriptions, then the reply field, on a
// docked surface with a soft shadow, no rule (lib/hub-page.ts:257-260 .strip; laptop column :293-295). From 900 px it keeps the post's column.
import type { ReactElement, ReactNode } from 'react';

/** A question update must not cancel Delete or Send on an active recording. */
export function answerControl(target: Element): { control: Element; recording: boolean } | null {
  const control = target.closest('[data-slot="answer-strip"] button');
  return control ? { control, recording: Boolean(control.closest('[data-slot="reply-field"][data-recording]')) } : null;
}

export interface AnswerStripProps {
  /** AnswerButtons (inStrip) and a ReplyField, in that order. */
  children: ReactNode;
  choices?: boolean;
}

export function AnswerStrip({ children, choices }: AnswerStripProps): ReactElement {
  return (
    <div data-slot="answer-strip" className="answer-strip relative flex-none bg-bg-primary px-gutter pt-10 wide:px-0">
      <div className="grid gap-8 wide:mx-auto wide:max-w-column wide:px-gutter">
        {choices ? <p className="text-center type-footnote text-label-secondary">Type a condition below, then tap a choice to send both.</p> : null}
        {children}
      </div>
    </div>
  );
}
