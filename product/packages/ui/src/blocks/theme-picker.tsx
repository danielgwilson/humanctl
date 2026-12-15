// The theme as three small previews with a radio under each, as iOS Display & Brightness draws it
// (lib/hub-settings-page.ts:93-101, :129-143, :259-261): Light, Dark and Automatic, which is light on the left half
// and dark on the right. Each preview is a post: a tile in the accent, two lines and a block.
import { useId, type ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { Pressable } from '../primitives/pressable';

export type Theme = 'light' | 'dark' | 'auto';

export interface ThemePickerProps {
  value: Theme;
  onChange: (theme: Theme) => void;
}

const LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark', auto: 'Automatic' };

function Mini({ dark }: { dark: boolean }): ReactElement {
  const s = dark ? 'dark' : 'light';
  return (
    <g>
      <rect width="88" height="60" className={`theme-${s}-ground`} />
      <rect x="9" y="10" width="15" height="15" rx="4.2" className="theme-tile" />
      <rect x="30" y="11" width="34" height="4.5" rx="2.25" className={`theme-${s}-line`} />
      <rect x="30" y="19.5" width="49" height="4.5" rx="2.25" className={`theme-${s}-line theme-line-faint`} />
      <rect x="9" y="33" width="70" height="18" rx="5" className={`theme-${s}-block`} />
    </g>
  );
}

function Preview({ theme, clip }: { theme: Theme; clip: string }): ReactElement {
  return (
    <svg viewBox="0 0 88 60" aria-hidden="true">
      <Mini dark={theme === 'dark'} />
      {theme === 'auto' ? (
        <>
          <clipPath id={clip}>
            <rect x="44" width="44" height="60" />
          </clipPath>
          <g clipPath={`url(#${clip})`}>
            <Mini dark />
          </g>
        </>
      ) : null}
    </svg>
  );
}

export function ThemePicker({ value, onChange }: ThemePickerProps): ReactElement {
  const clip = `theme-half-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  return (
    <div data-slot="theme-picker" role="radiogroup" aria-label="Theme" className="theme-picker">
      {(['light', 'dark', 'auto'] as const).map((t) => (
        <Pressable
          key={t}
          role="radio"
          aria-checked={t === value}
          onClick={() => onChange(t)}
          className="theme-choice type-subheadline"
        >
          <span className="theme-preview">
            <Preview theme={t} clip={clip} />
          </span>
          <span>{LABEL[t]}</span>
          <span className="theme-radio">
            <Glyph name="check" className="size-glyph-mini" />
          </span>
        </Pressable>
      ))}
    </div>
  );
}
