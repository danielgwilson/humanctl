// Parse paragraphs, bold, italic, inline code, code blocks, links and lists into a small tree for rendering.
// Unsupported syntax, including heading markers and raw HTML, remains plain text. The parser runs without a browser.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; children: Inline[] }
  | { kind: 'em'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] };

export type MdBlock =
  | { kind: 'p'; lines: Inline[][] }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: Inline[][] };

const FENCE = /^\s*```/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,9})[.)]\s+(.*)$/;
const BARE = /https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/;
/** Only web links: a [label](javascript:...) is text. */
const safeHref = (u: string): string | null => (/^https?:\/\//i.test(u) ? u : null);

export function parseMarkdown(text: string): MdBlock[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: MdBlock[] = [];
  let para: string[] = [];
  const flush = (): void => {
    if (para.length) out.push({ kind: 'p', lines: para.map((l) => parseInline(l)) });
    para = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (FENCE.test(line)) {
      flush();
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && !FENCE.test(lines[j]!)) body.push(lines[j++]!);
      // An unclosed fence runs to the end, as in GitHub.
      out.push({ kind: 'code', text: body.join('\n') });
      i = j;
      continue;
    }
    const bullet = BULLET.exec(line);
    const number = NUMBER.exec(line);
    if (bullet || number) {
      flush();
      const ordered = Boolean(number && !bullet);
      const items: Inline[][] = [];
      const start = ordered && number ? Number(number[1]) : 1;
      let j = i;
      for (; j < lines.length; j += 1) {
        const b = BULLET.exec(lines[j]!);
        const n = NUMBER.exec(lines[j]!);
        if (ordered ? !n || b : !b) break;
        items.push(parseInline(ordered ? n![2]! : b![1]!));
      }
      out.push({ kind: 'list', ordered, start, items });
      i = j - 1;
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  return out;
}

/**
 * Inline Markdown: `code`, [label](url), **bold**, *italic* or _italic_, and bare web addresses. A link's label is
 * read with no links of its own (bare: false), so a link never holds another.
 */
export function parseInline(s: string, bare = true): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const text = (): void => {
    if (buf) out.push({ kind: 'text', text: buf });
    buf = '';
  };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    if (rest[0] === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) { text(); out.push({ kind: 'code', text: s.slice(i + 1, end) }); i = end + 1; continue; }
    }
    if (rest[0] === '[') {
      const m = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(rest);
      const href = m ? safeHref(m[2]!) : null;
      if (bare && m && href) { text(); out.push({ kind: 'link', href, children: parseInline(m[1]!, false) }); i += m[0].length; continue; }
    }
    if (rest.startsWith('**') || rest.startsWith('__')) {
      const mark = rest.slice(0, 2);
      const end = s.indexOf(mark, i + 2);
      // Underscores inside a word (my__var__name) are not emphasis, as for a single one.
      const wordy = mark === '__' && ((i > 0 && /\w/.test(s[i - 1]!)) || /\w/.test(s[end + 2] ?? ''));
      if (end > i + 2 && !wordy && !/\s/.test(s[i + 2]!) && !/\s/.test(s[end - 1]!)) { text(); out.push({ kind: 'strong', children: parseInline(s.slice(i + 2, end), bare) }); i = end + 2; continue; }
    }
    if ((rest[0] === '*' || rest[0] === '_') && rest[1] !== rest[0]) {
      const mark = rest[0];
      const end = s.indexOf(mark, i + 1);
      // An underscore inside a word (snake_case) is not emphasis.
      const wordy = mark === '_' && ((i > 0 && /\w/.test(s[i - 1]!)) || (end > 0 && /\w/.test(s[end + 1] ?? '')));
      if (end > i + 1 && !wordy && !/\s/.test(s[i + 1]!) && !/\s/.test(s[end - 1]!)) { text(); out.push({ kind: 'em', children: parseInline(s.slice(i + 1, end), bare) }); i = end + 1; continue; }
    }
    const addr = bare ? BARE.exec(rest) : null;
    if (addr && addr.index === 0) { text(); out.push({ kind: 'link', href: addr[0], children: [{ kind: 'text', text: linkLabel(addr[0]) }] }); i += addr[0].length; continue; }
    buf += s[i];
    i += 1;
  }
  text();
  return out;
}

/** A bare address shows its host and path (lib/hub-page.ts:432-436). */
export function linkLabel(href: string): string {
  try {
    const u = new URL(href);
    return u.host + (u.pathname.length > 1 ? u.pathname : '');
  } catch {
    return href;
  }
}
