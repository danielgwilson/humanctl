// A notice at the top of a list: a bold first line, plain words under it, and a button (lib/hub-diag-page.ts:101-104,
// the light page's line: "Light page", why, and Load the full page).
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';

export interface NoticeProps {
  title: string;
  text: string;
  action?: { label: string; onPress: () => void };
}

export function Notice({ title, text, action }: NoticeProps): ReactElement {
  return (
    <div data-slot="notice" role="status" className="notice squircle type-subheadline text-label-secondary">
      <b className="block font-semibold text-label-primary">{title}</b>
      {text}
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
