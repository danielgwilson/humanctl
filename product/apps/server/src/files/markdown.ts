// Render Markdown attachments as pages with headings, paragraphs, emphasis, code, links, lists, quotes, rules and
// pipe tables. Escape the source before adding tags and serve the page with a script-free CSP (routes/files.ts).
// Wide tables scroll with the first column fixed.

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

// Bold and italic, on escaped text.
const emphasis = (s: string): string => s
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');

const anchor = (href: string, text: string): string => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

/* eslint-disable no-control-regex */
// On escaped text, replace code spans, whole links and bare addresses with placeholders in that order. This prevents
// a later pass from inserting a new tag inside an href attribute.
function inline(raw: string): string {
  const held: string[] = [];
  const hold = (html: string): string => { held.push(html); return `\u0000${held.length - 1}\u0000`; };
  let s = esc(raw).replace(/`([^`]+)`/g, (_m, c: string) => hold(`<code>${c}</code>`));
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)\u0000]+)\)/g, (_m, text: string, href: string) => hold(anchor(href, emphasis(text))));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<\u0000]+[^\s<.,;:!?)\]\u0000])/g, (_m, pre: string, href: string) => pre + hold(anchor(href, href)));
  s = emphasis(s);
  // A held link's text may hold a code span; each pass puts back one level.
  for (let i = 0; i < 4 && /\u0000\d+\u0000/.test(s); i += 1) s = s.replace(/\u0000(\d+)\u0000/g, (_m, n: string) => held[Number(n)] ?? '');
  return s;
}
/* eslint-enable no-control-regex */

const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const isRule = (line: string): boolean => /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line) && line.includes('-') && line.includes('|');

export function markdownBody(src: string): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  const para: string[] = [];
  const flush = (): void => { if (para.length) { out.push(`<p>${inline(para.join('\n')).replace(/\n/g, '<br>')}</p>`); para.length = 0; } };
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) { body.push(lines[i]!); i += 1; }
      i += 1;
      out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (!line.trim()) { flush(); i += 1; continue; }
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (h) { flush(); out.push(`<h${h[1]!.length}>${inline(h[2]!)}</h${h[1]!.length}>`); i += 1; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); i += 1; continue; }
    if (line.includes('|') && i + 1 < lines.length && isRule(lines[i + 1]!)) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]!).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'c' : 'r') : ''));
      // A short cell stays on one line and the table scrolls; a long one wraps inside a column of its own width.
      const cls = (k: number, text = ''): string => { const c = [align[k], text.length > 40 ? 'w' : ''].filter(Boolean).join(' '); return c ? ` class="${c}"` : ''; };
      i += 2;
      const rows: string[] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
        const c = cells(lines[i]!);
        rows.push(`<tr>${head.map((_, k) => `<td${cls(k, c[k] ?? '')}>${inline(c[k] ?? '')}</td>`).join('')}</tr>`);
        i += 1;
      }
      out.push(`<div class="tw"><table><thead><tr>${head.map((c, k) => `<th${cls(k)}>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) { body.push(lines[i]!.replace(/^\s*>\s?/, '')); i += 1; }
      out.push(`<blockquote>${markdownBody(body.join('\n'))}</blockquote>`);
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const ordered = /\d/.test(item[2]!);
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]!);
        if (m) { items.push(m[3]!); i += 1; continue; }
        // An indented line continues the item above it.
        if (lines[i]!.trim() && /^\s{2,}/.test(lines[i]!) && items.length) { items[items.length - 1] += `\n${lines[i]!.trim()}`; i += 1; continue; }
        break;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t).replace(/\n/g, '<br>')}</li>`).join('')}</${tag}>`);
      continue;
    }
    para.push(line);
    i += 1;
  }
  flush();
  return out.join('\n');
}

const STYLE = `
:root { color-scheme: light dark; --ink: #000; --ink2: rgba(60,60,67,.6); --bg: #fff; --fill: #F2F2F7; --sep: rgba(60,60,67,.29); --tint: #007AFF; }
@media (prefers-color-scheme: dark) { :root { --ink: #fff; --ink2: rgba(235,235,245,.6); --bg: #1C1C1E; --fill: #2C2C2E; --sep: rgba(84,84,88,.65); --tint: #0A84FF; } }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--ink); font: 400 17px/24px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif; letter-spacing: -.3px; overflow-wrap: anywhere; }
main { max-width: 720px; margin: 0 auto; }
main > :first-child { margin-top: 0; }
h1, h2, h3, h4, h5, h6 { margin: 24px 0 8px; font-weight: 700; letter-spacing: -.4px; text-wrap: balance; }
h1 { font-size: 28px; line-height: 34px; } h2 { font-size: 22px; line-height: 28px; } h3 { font-size: 20px; line-height: 25px; } h4, h5, h6 { font-size: 17px; line-height: 22px; }
p, ul, ol, pre, blockquote, .tw { margin: 0 0 14px; }
ul, ol { padding-left: 24px; } li + li { margin-top: 4px; }
a { color: var(--tint); text-decoration: none; }
code { font: 400 14px/20px ui-monospace, "SF Mono", Menlo, Consolas, monospace; letter-spacing: 0; padding: 1px 5px; border-radius: 6px; background: var(--fill); }
pre { padding: 12px; border-radius: 14px; background: var(--fill); overflow-x: auto; overflow-wrap: normal; }
pre code { padding: 0; background: none; white-space: pre; }
blockquote { padding: 2px 0 2px 14px; border-left: 3px solid var(--sep); color: var(--ink2); }
blockquote > :last-child { margin-bottom: 0; }
hr { height: 1px; border: 0; margin: 20px 0; background: var(--sep); }
.tw { overflow-x: auto; -webkit-overflow-scrolling: touch; border-radius: 14px; background: var(--fill); }
table { border-collapse: collapse; min-width: 100%; font: 400 15px/20px inherit; font-family: inherit; letter-spacing: -.2px; font-variant-numeric: tabular-nums; overflow-wrap: normal; }
th, td { padding: 9px 12px; text-align: left; vertical-align: top; white-space: nowrap; }
td.w { white-space: normal; min-width: 32ch; }
th { font-weight: 600; color: var(--ink2); font-size: 13px; }
td { border-top: 1px solid var(--sep); }
.r { text-align: right; } .c { text-align: center; }
/* The first column stays in view as the rest scrolls, and takes at most 42% of the screen. */
th:first-child, td:first-child { position: sticky; left: 0; max-width: 42vw; overflow: hidden; text-overflow: ellipsis; background: var(--fill); box-shadow: 1px 0 0 var(--sep); }
`;

export function markdownPage(src: string, title: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${esc(title)}</title><style>${STYLE}</style></head>
<body><main>
${markdownBody(src)}
</main></body></html>
`;
}
