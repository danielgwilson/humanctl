// A notice at the top of a list: a bold first line, plain words under it, and a button (lib/hub-diag-page.ts:101-104,
// the light page's line: "Light page", why, and Load the full page).
import type { ReactElement } from 'react';
import { cn } from '../lib/cn';
import { Pressable } from '../primitives/pressable';

export interface NoticeProps {
  title: string;
  text: string;
  /** Preserve line breaks and allow selection of a recovered draft. */
  verbatim?: boolean;
  action?: { label: string; onPress: () => void };
}

export function Notice({ title, text, action, verbatim }: NoticeProps): ReactElement {
  return (
    <div data-slot="notice" role="status" className={cn('notice squircle type-subheadline text-label-secondary', verbatim && 'min-h-0 min-w-0 overflow-y-auto tablet:max-w-column')}>
      <b className="block font-semibold text-label-primary">{title}</b>
      {verbatim ? <span className="select-text wrap-anywhere whitespace-pre-wrap">{text}</span> : text}
      {action ? (
        <>
          <br />
          <Pressable type="button" onClick={action.onPress} className="notice-action type-subheadline-emphasized">
            {action.label}
          </Pressable>
        </>
      ) : null}
    </div>
  );
}
