// Settings covers the originating tab. A tap slides it in from the right over 420 ms and a keyboard action
// fades it in over 160 ms. Reverse the same transition on close. From 900 px, preserve the feed’s 640 px column
// beside the rail. SettingsSection can restrict a group to touch or fine pointers. SettingsRow places the
// control beside or below the label. SettingsGlyphTile follows the iOS Settings style. KindBadgeSample and
// PullMarkSample preview the badge and refresh dial.
import { useLayoutEffect, useRef, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { AvatarTile } from '../ios/avatar-tile';
import { Glyph, type GlyphName } from '../icons/glyph';
import { cn } from '../lib/cn';

export interface SettingsScreenProps {
  open: boolean;
  /** Opened by a key: it fades in place, and fades out when it closes. */
  fade?: boolean;
  /** A NavBar. */
  bar: ReactNode;
  /** SettingsSection items, in order. */
  children: ReactNode;
  /** The line under the last section. */
  footnote?: string;
  labelledBy?: string;
  /** Inside a frame (the catalog) the screen fills its parent instead of the window. */
  contained?: boolean;
}

export function SettingsScreen({ open, fade = false, bar, children, footnote, labelledBy, contained = false }: SettingsScreenProps): ReactElement {
  const box = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // The way it opens is set with no transition before it opens, or the last way it opened would decide how this
  // one moves (lib/hub-settings-page.ts:311-314). It closes the way it opened.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (open) {
      el.style.transition = 'none';
      el.classList.toggle('is-fade', fade);
      void el.offsetWidth;
      el.style.transition = '';
      el.classList.add('is-open');
      if (body.current) body.current.scrollTop = 0;
    } else el.classList.remove('is-open');
  }, [open, fade]);
  return (
    <section
      ref={box}
      data-slot="settings-screen"
      aria-labelledby={labelledBy}
      aria-hidden={!open}
      inert={!open}
      className={cn('settings-screen', contained && 'is-contained')}
    >
      {bar}
      <div ref={body} className="settings-body">
        <div className="settings-column">
          {children}
          {footnote ? <p className="settings-end type-footnote text-label-secondary">{footnote}</p> : null}
        </div>
      </div>
    </section>
  );
}

export interface SettingsSectionProps {
  /** The heading over the box; none when empty. */
  title?: string;
  children: ReactNode;
  /** touch: hidden where there is a fine pointer (Swipe). pointer: shown only there (Keyboard). */
  device?: 'touch' | 'pointer';
}

export function SettingsSection({ title, children, device }: SettingsSectionProps): ReactElement {
  return (
    <section data-slot="settings-section" className={cn('settings-section', !title && 'is-untitled', device && `is-${device}-only`)}>
      {title ? <h2 className="settings-heading type-footnote-emphasized text-label-secondary">{title}</h2> : null}
      <div className="settings-box squircle">{children}</div>
    </section>
  );
}

export interface SettingsRowProps {
  title: string;
  /** The line under the title. */
  sub?: string;
  /** A tile or sample on the left. */
  icon?: ReactNode;
  /** A control or a value on the right, or under the words when wide. */
  right?: ReactNode;
  /** The control takes its own line under the words (a segmented control). */
  wide?: boolean;
  /** The row is a link: a plain tap calls onOpen; a modifier or middle click opens the address in a new tab. */
  href?: string;
  onOpen?: () => void;
}

export function SettingsRow({ title, sub, icon, right, wide = false, href, onOpen }: SettingsRowProps): ReactElement {
  const inner = (
    <>
      {icon ? <span className="settings-row-icon">{icon}</span> : null}
      <span className="settings-row-words">
        <span className="block type-body">{title}</span>
        {sub ? <span className="settings-row-sub type-footnote text-label-secondary">{sub}</span> : null}
      </span>
      {right || href ? (
        <span className="settings-row-right type-body text-label-secondary">
          {right}
          {href ? <Glyph name="chev" className="size-glyph-mini text-label-tertiary" /> : null}
        </span>
      ) : null}
    </>
  );
  const cls = cn('settings-row', icon && 'has-icon', wide && 'is-wide');
  if (href) {
    const click = (e: MouseEvent<HTMLAnchorElement>): void => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      onOpen?.();
    };
    return (
      <a data-slot="settings-row" href={href} onClick={click} className={cls}>
        {inner}
      </a>
    );
  }
  return (
    <div data-slot="settings-row" className={cls}>
      {inner}
    </div>
  );
}

/** A glyph on a small tile in the hidden color (.sg-g): the Hidden row's eye. */
export function SettingsGlyphTile({ glyph }: { glyph: GlyphName }): ReactElement {
  return (
    <span className="settings-glyph-tile squircle">
      <Glyph name={glyph} className="size-glyph-settings" />
    </span>
  );
}

export type KindBadge = 'ask' | 'chart' | 'check' | 'doc';
// The four kind glyphs on a 16 unit grid (lib/hub-tiles-page.ts:83-88).
const KIND: Record<KindBadge, string[]> = {
  ask: ['M5.5 6.1a2.6 2.6 0 1 1 3.9 2.2c-.9.5-1.4 1-1.4 2', 'M8 12.7v.1'],
  chart: ['M4.2 12.4V9.2M8 12.4V3.8M11.8 12.4V6.8'],
  check: ['M3.8 8.5l2.8 2.8 5.6-6.2'],
  doc: ['M4.9 2.4h4l3 3v7.3a.9.9 0 0 1-.9.9H4.9a.9.9 0 0 1-.9-.9V3.3a.9.9 0 0 1 .9-.9Z', 'M6.6 9.6h2.8'],
};

/** The tile with the kind badge on its corner, which grows in when on (the Settings sample, .sg-i .tile-k). */
export function KindBadgeSample({ on, kind = 'chart' }: { on: boolean; kind?: KindBadge }): ReactElement {
  return (
    <span className="kind-sample">
      <AvatarTile mark="claude" hue="indigo" />
      <span className={cn('kind-badge', !on && 'is-off')}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          {KIND[kind].map((d) => <path key={d} d={d} />)}
        </svg>
      </span>
    </span>
  );
}

/** The pull to refresh dial as it loads, in the icon's colors or the accent (.sg-mark). */
export function PullMarkSample({ accent }: { accent: boolean }): ReactElement {
  return (
    <span className={cn('pull-sample', accent && 'is-accent')}>
      <svg viewBox="0 0 28 28" fill="none" strokeLinecap="round" aria-hidden="true">
        <circle className="pull-sample-knob" cx="14" cy="14" r="13" />
        <path className="pull-sample-line" d="M21.60 17.07A8.2 8.2 0 1 1 21.60 10.93" />
        <path className="pull-sample-line" d="M19.6 14H24.2" />
      </svg>
    </span>
  );
}
