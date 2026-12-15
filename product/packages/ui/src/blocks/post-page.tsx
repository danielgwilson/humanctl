// A page block: an attached page (an HTML or Markdown file) as one row with the page glyph, its name and a
// chevron, in a grouped box (lib/hub-page.ts:156-159 .row.page, markup :469). Tapping it opens the page. On the
// open post the page's live thumbnail sits over the row, 220 px of it, sandboxed and taking no taps of its own; a
// tap on it opens the page too (lib/hub-viewer-page.ts:51-56, lib/hub-page.ts:471).
import type { ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { ListRowButton } from '../ios/list-row';
import type { PageBlock } from '../lib/post-types';

export interface PostPageProps {
  block: PageBlock;
  /** The row or the thumbnail was tapped: the page's address and the name it shows. */
  onOpenPage?: (url: string, title: string) => void;
  /** Show the page's live thumbnail over its row (the open post). */
  preview?: boolean;
}

/** The name a page shows: its title, else its file name. */
export function pageName(block: PageBlock): string {
  if (block.title) return block.title;
  const cut = block.path.lastIndexOf('/');
  return block.path.slice(cut + 1) || 'Page';
}

export function PostPage({ block, onOpenPage, preview = false }: PostPageProps): ReactElement {
  if (preview) {
    return (
      <GroupedList>
        <span className="page-preview cursor-pointer" aria-hidden="true" onClick={() => onOpenPage?.(block.url, pageName(block))}>
          <iframe className="page-preview-frame" tabIndex={-1} aria-hidden="true" scrolling="no" sandbox="allow-scripts" referrerPolicy="no-referrer" loading="lazy" title="" src={block.url} />
        </span>
        {/* Its own box, so the row is a first row and draws no hairline over it, as today's .att .row. */}
        <div>
          <ListRowButton alone glyph="page" label={pageName(block)} onClick={() => onOpenPage?.(block.url, pageName(block))} />
        </div>
      </GroupedList>
    );
  }
  return (
    <GroupedList unclipped>
      <ListRowButton alone glyph={block.board ? 'board' : 'page'} label={pageName(block)} onClick={() => onOpenPage?.(block.url, pageName(block))} />
    </GroupedList>
  );
}
