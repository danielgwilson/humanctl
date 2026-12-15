import type { ReactElement } from 'react';

// The tab bar's two glyphs on their 26 unit grid, outlined when the tab is not selected and filled when it is
// (lib/hub-page.ts:374-379 at the reference), and the board rail's two (lib/hub-taste-host.ts:263-264 at the reference):
// All cards (a grid) and Swipe cards (a card between two edges), outlined only.

export type TabGlyphName = 'feed' | 'taste' | 'grid' | 'cards';

export interface TabGlyphProps {
  name: TabGlyphName;
  selected: boolean;
  className?: string;
}

const FEED_ON = 'M7.7 3h10.6A3.7 3.7 0 0 1 22 6.7v12.6a3.7 3.7 0 0 1-3.7 3.7H7.7A3.7 3.7 0 0 1 4 19.3V6.7A3.7 3.7 0 0 1 7.7 3ZM8.2 6.8A1.2 1.2 0 0 0 7 8v3.8A1.2 1.2 0 0 0 8.2 13h9.6a1.2 1.2 0 0 0 1.2-1.2V8a1.2 1.2 0 0 0-1.2-1.2ZM7.9 15.3a.9.9 0 0 0 0 1.8h10.2a.9.9 0 0 0 0-1.8ZM7.9 18.4a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8Z';

export function TabGlyph({ name, selected, className }: TabGlyphProps): ReactElement {
  if (name === 'grid' || name === 'cards') {
    return (
      <svg className={className} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          {name === 'grid' ? (
            <>
              <rect x={4.4} y={4.4} width={7.2} height={7.2} rx={2} />
              <rect x={14.4} y={4.4} width={7.2} height={7.2} rx={2} />
              <rect x={4.4} y={14.4} width={7.2} height={7.2} rx={2} />
              <rect x={14.4} y={14.4} width={7.2} height={7.2} rx={2} />
            </>
          ) : (
            <>
              <rect x={7.4} y={4.4} width={11.2} height={17.2} rx={3} />
              <path d="M3.6 8.4v9.2M22.4 8.4v9.2" />
            </>
          )}
        </g>
      </svg>
    );
  }
  if (name === 'feed') {
    return (
      <svg className={className} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
        {selected ? (
          <path fill="currentColor" fillRule="evenodd" d={FEED_ON} />
        ) : (
          <>
            <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
              <rect x={4.9} y={3.9} width={16.2} height={18.2} rx={3} />
              <path d="M8.4 16.2h9.2M8.4 19.2h5.6" />
            </g>
            <rect x={8} y={7.3} width={10} height={5.6} rx={1.2} fill="currentColor" />
          </>
        )}
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
      <g fill={selected ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <rect x={3.9} y={9.9} width={18.2} height={12.2} rx={3} />
      </g>
      <path d="M6.6 6.4h12.8M9.4 3h7.2" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}
