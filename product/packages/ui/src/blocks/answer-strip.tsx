// The strip pinned under an open post: the answer buttons with their descriptions, then the reply field, on a
// docked surface with a soft shadow, no rule (lib/hub-page.ts:257-260 .strip; laptop column :293-295). From 900 px it keeps the post's column.
import type { ReactElement, ReactNode } from 'react';

/** A question update must not cancel Delete or Send on an active recording. */
export function answerControl(target: Element): { control: Element; recording: boolean } | null {
  const control = target.closest('[data-slot="answer-strip"] button');
  return control ? { control, recording: Boolean(control.closest('[data-slot="reply-field"][data-recording]')) } : null;
}

/** A shortcut for a clipped option reveals it. A second, deliberate press can answer. */
export function stripChoiceReady(screen: HTMLElement | null, number: number): boolean {
  const strip = screen?.querySelector('[data-slot="answer-strip"]');
  const button = strip?.querySelector<HTMLButtonElement>(`[data-slot="answer-buttons"] button[aria-keyshortcuts="${number}"]`);
  if (!strip || !button || button.disabled) return false;
  const area = strip.getBoundingClientRect();
  const r = button.getBoundingClientRect();
  if (r.top < area.top || r.bottom > area.bottom) {
    button.scrollIntoView({ block: 'center' });
    button.focus({ preventScroll: true });
    return false;
  }
  return true;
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
