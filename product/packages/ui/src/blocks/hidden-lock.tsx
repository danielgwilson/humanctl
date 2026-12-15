// The lock under the Hidden panel on Taste (lib/hub-hidden-panel-page.ts:199-208 and CSS :41-60): "Ask for Face ID"
// (Touch ID, Windows Hello, your screen lock or a passkey, by device), its state in words, an iOS switch in the hidden
// color, "Add this device" while the lock is on and this page can ask, and a note under it.
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';
import { Switch } from '../primitives/switch';

export interface HiddenLockProps {
  /** What the device calls its check: "Face ID", "Touch ID", "Windows Hello". */
  word: string;
  on: boolean;
  /** Until the lock's state is known, and while it is off on a page that can not ask for a passkey. */
  disabled?: boolean;
  /** "Add this device" shows. */
  canAdd?: boolean;
  /** The note under the group: words, with a command drawn as code between them. */
  note?: { before: string; command?: string; after?: string };
  onToggle: () => void;
  onAdd?: () => void;
}

export function HiddenLock({ word, on, disabled = false, canAdd = false, note, onToggle, onAdd }: HiddenLockProps): ReactElement {
  const name = `Ask for ${word}`;
  return (
    <div data-slot="hidden-lock">
      <p className="mx-32 mt-20 type-footnote-emphasized text-label-secondary">Lock</p>
      <div className="squircle relative mx-gutter mt-8 overflow-hidden rounded-control bg-bg-grouped">
        <div className="hidden-entry">
          <span className="min-w-0 flex-1">
            <span className="hidden-entry-title type-body">{name}</span>
            <span className="mt-px block type-subheadline text-label-secondary">{on ? 'On, for every device' : 'Before hidden things show'}</span>
          </span>
          <span className="mr-12 flex-none">
            <Switch tone="hidden" label={`${name} before hidden things show`} checked={on} disabled={disabled} onCheckedChange={() => onToggle()} />
          </span>
        </div>
        {canAdd && onAdd ? (
          <Pressable type="button" onClick={onAdd} className="relative flex min-h-tap-target w-full items-center pl-12 text-left type-body text-tint-text hairline-t hairline-start-12 transition-hover active:bg-fill-default pointer-hover:bg-fill-default">
            Add this device
          </Pressable>
        ) : null}
      </div>
      {note ? (
        <p className="mx-32 mt-8 type-footnote text-label-secondary text-pretty">
          {note.before}
          {note.command ? <code className="type-mono text-label-primary">{note.command}</code> : null}
          {note.after ?? ''}
        </p>
      ) : null}
    </div>
  );
}
