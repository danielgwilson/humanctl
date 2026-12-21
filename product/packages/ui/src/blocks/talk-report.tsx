// The board shows recording and transcription status below its progress line.
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';

export interface TalkReportProps {
  /** `busy` while the server works on it, `warn` where something was not kept or sent. */
  tone?: 'busy' | 'ok' | 'warn' | 'note';
  title: string;
  text: string;
  /** Open the first affected comment or retry an upload. */
  action?: { label: string; onPress: () => void };
  /** Absent while the line must stay (recording). */
  onClose?: () => void;
}

export function TalkReport({ tone = 'note', title, text, action, onClose }: TalkReportProps): ReactElement {
  return (
    <div data-slot="talk-report" role="status" data-tone={tone} className={cn('talk-report squircle', `is-${tone}`)}>
      <div className="talk-report-body">
        <b className="type-subheadline-emphasized">{title}</b>
        <span className="type-footnote">{text}</span>
      </div>
      {action || onClose ? (
        <div className="talk-report-actions">
          {action ? <Pressable type="button" onClick={action.onPress} className="talk-report-action type-subheadline-emphasized">{action.label}</Pressable> : null}
          {onClose ? <Pressable type="button" onClick={onClose} className="talk-report-action is-quiet type-subheadline">Close</Pressable> : null}
        </div>
      ) : null}
    </div>
  );
}
