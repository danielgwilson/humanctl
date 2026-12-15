// What a link to a hidden post or a hidden board shows while hidden things are off (lib/hub-hidden-page.ts:72-77
// .hid-lock and :271-284 hidLockView; the board's own page lib/hub-lock-page.ts:62-145): a lock, one line, and
// Show, which shows hidden things (passing the lock first when it is on).
import type { ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Button } from '../primitives/button';

export interface HiddenLockedProps {
  /** "This post is hidden", "This board is hidden". */
  title: string;
  onShow: () => void;
}

export function HiddenLocked({ title, onShow }: HiddenLockedProps): ReactElement {
  return (
    <div data-slot="hidden-locked" className="grid min-h-hidden-locked place-items-center px-32 pb-tap-target">
      <div className="flex flex-col items-center text-center">
        <Glyph name="lock" className="size-glyph-lock text-label-secondary" />
        <b className="mt-10 type-headline">{title}</b>
        <div className="mt-20 grid w-hidden-show">
          <Button variant="fill" onClick={onShow}>Show</Button>
        </div>
      </div>
    </div>
  );
}
