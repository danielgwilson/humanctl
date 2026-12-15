// While placing a pin, replace the note bar with instructions and an exit action in BoardShell, the drawer
// and the viewer. The page also handles Escape to end placement.
import type { ReactElement } from 'react';
import { Pressable } from '../primitives/pressable';

export interface BoardPlacingBarProps {
  onCancel: () => void;
}

export function BoardPlacingBar({ onCancel }: BoardPlacingBarProps): ReactElement {
  return (
    <div data-slot="board-placing-bar" className="placing-bar squircle" role="group" aria-label="Pin a comment">
      <span className="type-subheadline">
        <span className="placing-bar-tap">Tap</span><span className="placing-bar-click">Click</span> the picture where the comment goes
      </span>
      <Pressable type="button" aria-label="Cancel" className="placing-bar-cancel type-subheadline-emphasized text-tint-text" onClick={onCancel}>Cancel<kbd className="placing-bar-kbd" aria-hidden="true">Esc</kbd></Pressable>
    </div>
  );
}
