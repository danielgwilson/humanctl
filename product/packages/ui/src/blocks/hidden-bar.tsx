// The "Showing hidden" row under the large title while hidden things show (lib/hub-hidden-page.ts:62-71, markup
// :125): the eye and the words in the hidden color, Hide on the right; no ground, one hairline under it from the
// gutter. Hide turns hidden things off again.
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';

export interface HiddenBarProps {
  onHide: () => void;
}

export function HiddenBar({ onHide }: HiddenBarProps): ReactElement {
  return (
    <div data-slot="hidden-bar" className="relative flex h-tap-target items-center justify-between pl-gutter hairline-b hairline-start-gutter wide:hairline-end-gutter type-subheadline-emphasized text-hidden-mark">
      <span className="inline-flex items-center gap-6">
        <Glyph name="eye" className="size-glyph-compact" />
        Showing hidden
      </span>
      <Pressable type="button" onClick={onHide} className="h-tap-target px-gutter type-subheadline text-hidden-mark transition-press active:opacity-(--number-press-opacity)">
        Hide
      </Pressable>
    </div>
  );
}
