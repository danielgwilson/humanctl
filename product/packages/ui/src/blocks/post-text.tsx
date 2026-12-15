// A text block: the post's prose (lib/hub-page.ts:139-140 .prose), its Markdown drawn as the post format says text
// is: paragraphs (a single line break kept, as today's pre-line), bold, italic, inline code, code blocks, links and
// lists; raw HTML shows as text (post-markdown.ts). Bare web addresses become tint links that show host and path
// (lib/hub-page.ts:432-436). In the feed the first text block is cut at five lines (lib/hub-page.ts:140). richText,
// for replies and an ask's words, draws links, bold and code only, as before.
import { createContext, Fragment, useContext, type ReactElement, type ReactNode } from 'react';
import { parseMarkdown, type Inline, type MdBlock } from './post-markdown';
import { cn } from '../lib/cn';
import type { TextBlock } from '../lib/post-types';

// Only complete post paths may use a relative link in a thread. Keep them
// on this browser's origin so a laptop URL also works on a paired phone.
const LINK = /\[([^[\]\r\n]{1,120})\]\((\/i\/[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._-]{0,79}\/[A-Za-z0-9][A-Za-z0-9._-]{0,127})\)|[Hh][Tt][Tt][Pp][Ss]?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;
const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g;

function linkLabel(href: string): string {
  try {
    const u = new URL(href);
    return u.host + (u.pathname.length > 1 ? u.pathname : '');
  } catch {
    return href;
  }
}

function inline(text: string, key: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <b key={`${key}b${i}`} className="font-semibold">{part.slice(2, -2)}</b>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={`${key}c${i}`} className="type-mono">{part.slice(1, -1)}</code>;
    return part;
  });
}

// The Feed and open post share a tab. When it holds unsent work, keep it open
// and pause any live recording even if the browser opens the link in the background.
export const KeepPostTab = createContext<(() => void) | undefined>(undefined);

function PostLink({ href, label }: { href: string; label: string }): ReactElement {
  const pause = useContext(KeepPostTab);
  return (
    <a href={href} className="text-tint-text" rel="noopener noreferrer"
      target={pause ? '_blank' : undefined} onClick={pause} aria-description={pause ? 'Opens in a new tab' : undefined}>
      {label}
    </a>
  );
}

/** Text with its links made live and its bold and code drawn. */
export function richText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const i = m.index ?? 0;
    out.push(...inline(text.slice(at, i), `t${at}`));
    out.push(m[2] ? (
      <PostLink key={`l${i}`} href={m[2]} label={m[1]!} />
    ) :
      <a key={`l${i}`} href={m[0]} target="_blank" rel="noopener noreferrer" className="text-tint-text">
        {linkLabel(m[0])}
      </a>,
    );
    at = i + m[0].length;
  }
  out.push(...inline(text.slice(at), `t${at}`));
  return out;
}

function drawInline(nodes: Inline[], key: string): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}.${i}`;
    if (n.kind === 'text') return n.text;
    if (n.kind === 'code') return <code key={k} className="type-mono">{n.text}</code>;
    if (n.kind === 'strong') return <b key={k} className="font-semibold">{drawInline(n.children, k)}</b>;
    if (n.kind === 'em') return <i key={k}>{drawInline(n.children, k)}</i>;
    return (
      <a key={k} href={n.href} target="_blank" rel="noopener noreferrer" className="text-tint-text">
        {drawInline(n.children, k)}
      </a>
    );
  });
}

function drawBlock(b: MdBlock, i: number): ReactElement {
  if (b.kind === 'code') return <pre key={i} className="post-md-pre type-mono"><code>{b.text}</code></pre>;
  if (b.kind === 'list') {
    const items = b.items.map((it, j) => <li key={j}>{drawInline(it, `${i}.${j}`)}</li>);
    return b.ordered ? <ol key={i} start={b.start} className="post-md-list is-ordered">{items}</ol> : <ul key={i} className="post-md-list">{items}</ul>;
  }
  return (
    <p key={i}>
      {b.lines.map((l, j) => (
        <Fragment key={j}>
          {j > 0 ? <br /> : null}
          {drawInline(l, `${i}.${j}`)}
        </Fragment>
      ))}
    </p>
  );
}

export interface PostTextProps {
  block: TextBlock;
  /** The feed cuts the summary at five lines. */
  clamp?: boolean;
  /** The open post sets its first text a little further from the title (lib/hub-page.ts:251). */
  open?: boolean;
}

/** A text block, its Markdown drawn (post-markdown.ts). */
export function PostText({ block, clamp = false, open = false }: PostTextProps): ReactElement {
  return (
    <div data-slot="post-text" className={cn('post-md text-pretty wrap-anywhere', open ? 'mt-6' : 'mt-4', clamp && 'line-clamp-5')}>
      {parseMarkdown(block.text).map(drawBlock)}
    </div>
  );
}
