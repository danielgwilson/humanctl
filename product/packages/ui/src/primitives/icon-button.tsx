// A round or plain button that shows one glyph. Base UI Button underneath. Today's copies, one variant each:
//   header  .ed-b and .ed-eye beside the large title (lib/hub-appearance-page.ts:172-175, lib/hub-hidden-page.ts:48-58);
//           pressed is the eye while hidden things show, in the hidden color (lib/hub-hidden-page.ts:54)
//   send    .send in the reply row (lib/hub-page.ts:219-221)
//   voice   .mic in the reply row (lib/hub-voice-page.ts:21-22)
//   close   .pd-close on the board drawer (board.template.html:805-807)
//   plain   .rx-add, .tl-bk and .tl-more in a post's foot (lib/hub-page.ts:191-192, lib/hub-tools-page.ts:70-77)
//   bar     .tl-bar-save and .tl-bar-more in a pushed screen's bar (lib/hub-tools-page.ts:78-81)
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactElement } from 'react';
import { Glyph, type GlyphName } from '../icons/glyph';
import { cn } from '../lib/cn';

export const iconButtonVariants = cva('relative inline-grid flex-none place-items-center select-none', {
  variants: {
    variant: {
      header:
        'size-header-button rounded-capsule bg-fill-default text-tint-text transition-control active:scale-(--number-header-press-scale) pointer-hover:brightness-92 after:absolute after:-inset-4 aria-pressed:bg-hidden-mark aria-pressed:text-label-on-color',
      send: 'size-tap-target rounded-capsule bg-tint-fill text-tint-on transition-press disabled:pointer-events-none disabled:opacity-(--number-opacity-disabled-round) data-disabled:pointer-events-none data-disabled:opacity-(--number-opacity-disabled-round)',
      voice: 'size-tap-target rounded-capsule bg-bg-grouped text-tint-text transition-press',
      close: 'size-tap-target text-label-secondary before:absolute before:size-close-disc before:rounded-capsule before:bg-fill-default',
      plain: 'h-tap-target w-foot-button text-label-secondary transition-hover aria-pressed:text-tint-text pointer-hover:text-label-primary after:absolute after:inset-y-0 after:-inset-x-2',
      bar: 'size-tap-target text-tint-text transition-fade pointer-hover:opacity-(--number-hover-dim)',
    },
  },
  defaultVariants: { variant: 'plain' },
});

const GLYPH_SIZE: Record<NonNullable<VariantProps<typeof iconButtonVariants>['variant']>, string> = {
  header: 'size-glyph-header',
  send: 'size-glyph',
  voice: 'size-glyph-large',
  close: 'relative size-glyph-small',
  plain: 'size-glyph',
  bar: 'size-glyph-large',
};

export interface IconButtonProps extends VariantProps<typeof iconButtonVariants> {
  glyph: GlyphName;
  /** The accessible name; the glyph itself is hidden from assistive tech. */
  label: string;
  /** A toggle's state (save, a reaction): sets aria-pressed and tints a plain button. */
  pressed?: boolean;
  disabled?: boolean;
  /** A small dot on the top right corner (the Hidden eye's "there is something hidden" mark). */
  dot?: boolean;
  /** The button opens a menu. */
  menu?: boolean;
  shortcut?: string;
  /** A tooltip with the shortcut, for a pointer. */
  title?: string;
  /** The button itself is passed, for a menu or a picker to anchor to. */
  onClick?: (el: HTMLElement) => void;
}

export function IconButton({ glyph, label, variant = 'plain', pressed, disabled, dot, menu, shortcut, title, onClick }: IconButtonProps): ReactElement {
  const v = variant ?? 'plain';
  return (
    <ButtonPrimitive
      data-slot="icon-button"
      type="button"
      aria-label={label}
      title={title}
      aria-pressed={pressed}
      aria-haspopup={menu ? 'menu' : undefined}
      aria-keyshortcuts={shortcut}
      disabled={disabled}
      onClick={onClick ? (e) => onClick(e.currentTarget) : undefined}
      className={cn(iconButtonVariants({ variant: v }))}
    >
      <Glyph name={glyph} className={GLYPH_SIZE[v]} />
      {dot ? <i className="absolute top-0 right-0 size-header-dot rounded-capsule bg-hidden-mark ring-2 ring-bg-primary" aria-hidden="true" /> : null}
    </ButtonPrimitive>
  );
}
