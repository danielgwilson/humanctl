// The bar on a pushed screen: a back item on the left, the title centered while it fits, and actions on the
// right. Today's two copies: the open post's bar (lib/hub-page.ts:243-247, actions lib/hub-tools-page.ts:78-81)
// and the board's bar (board.template.html:470-480; 52 px tall from 600 px, lib/hub-taste-host.ts:113-114).
import { Button as ButtonPrimitive } from '@base-ui/react/button';
import type { ReactElement, ReactNode } from 'react';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';
import { CountRoll } from './count-roll';

export interface NavBarBack {
  label: string;
  onClick: () => void;
}

export interface NavBarProps {
  title: string;
  /** Quiet words after the title, such as the board's "10 / 24". */
  count?: string;
  /** The count's changed digit rolls (the board's count; CountRoll). */
  countRoll?: boolean;
  back?: NavBarBack;
  /** IconButton variant="bar" items, and text buttons (NavBarTextButton), right-aligned. */
  actions?: ReactNode;
  /** A hairline under the bar (the open post has one; the board's progress bar takes its place). */
  hairline?: boolean;
  /** The board's bar: 52 px tall from 600 px, its row as wide as the reading column. */
  variant?: 'post' | 'board';
}

export function NavBar({ title, count, countRoll = false, back, actions, hairline = false, variant = 'post' }: NavBarProps): ReactElement {
  return (
    <header data-slot="nav-bar" className={cn('relative flex-none bg-bg-primary pt-safe-top', hairline && 'hairline-b')}>
      <div
        className={cn(
          'flex h-nav-bar min-w-0 items-center whitespace-nowrap px-gutter type-headline',
          variant === 'post' && 'wide:mx-auto wide:max-w-column wide:px-0',
          variant === 'board' && 'tablet:mx-auto tablet:h-nav-bar-board tablet:w-column tablet:max-w-full tablet:px-0',
        )}
      >
        <div className="flex min-w-max grow shrink-0 basis-0 items-center">
          {back ? (
            <ButtonPrimitive
              type="button"
              onClick={back.onClick}
              className={cn(variant === 'board' && 'wide:hidden', '-ml-8 inline-flex h-nav-bar items-center gap-px type-body text-tint-text transition-fade active:opacity-(--number-opacity-nav-pressed) pointer-hover:opacity-(--number-hover-dim)')}
            >
              <Glyph name="chevLeft" className="size-glyph flex-none" />
              <span className="max-w-back-label truncate">{back.label}</span>
            </ButtonPrimitive>
          ) : null}
        </div>
        <div className="flex min-w-0 justify-center px-8">
          <b className="min-w-0 truncate font-semibold">{title}</b>
          {count ? (
            <span className="flex-none type-body text-label-secondary tabular-nums">
              {countRoll ? <><span>{'\u00A0\u00B7 '}</span><CountRoll text={count} /></> : `\u00A0\u00B7 ${count}`}
            </span>
          ) : null}
        </div>
        <div className="flex min-w-max grow shrink-0 basis-0 items-center justify-end">
          {actions ? <div className={cn('flex items-center', variant === 'post' && '-mr-12 wide:-mr-8')}>{actions}</div> : null}
        </div>
      </div>
    </header>
  );
}

export interface NavBarTextButtonProps {
  label: string;
  onClick: () => void;
}

/** A word in the bar's right side, such as the board's "Results" (board.template.html:478-479). */
export function NavBarTextButton({ label, onClick }: NavBarTextButtonProps): ReactElement {
  return (
    <ButtonPrimitive
      type="button"
      onClick={onClick}
      className="h-nav-bar type-body text-tint-text transition-fade active:opacity-(--number-opacity-nav-pressed)"
    >
      {label}
    </ButtonPrimitive>
  );
}
