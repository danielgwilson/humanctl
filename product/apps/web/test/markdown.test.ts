// A text block's Markdown (packages/ui blocks/post-markdown.ts): what is drawn, and what stays as written.

import { describe, expect, it } from 'vitest';

import { parseInline, parseMarkdown } from '@humanctl/ui/blocks/post-markdown';

describe('text block Markdown', () => {
  it('reads paragraphs, keeping a single line break, lists and a code block', () => {
    const blocks = parseMarkdown('One line\nnext line\n\n- a\n- **b**\n\n2. two\n3. three\n\n```\nnpm ci\n```\nafter');
    expect(blocks.map((b) => b.kind)).toEqual(['p', 'list', 'list', 'code', 'p']);
    expect(blocks[0]).toEqual({ kind: 'p', lines: [[{ kind: 'text', text: 'One line' }], [{ kind: 'text', text: 'next line' }]] });
    expect(blocks[1]).toMatchObject({ kind: 'list', ordered: false, items: [[{ kind: 'text', text: 'a' }], [{ kind: 'strong', children: [{ kind: 'text', text: 'b' }] }]] });
    expect(blocks[2]).toMatchObject({ kind: 'list', ordered: true, start: 2 });
    expect(blocks[3]).toEqual({ kind: 'code', text: 'npm ci' });
  });

  it('reads bold, italic, inline code and links; snake_case and raw HTML stay as written', () => {
    expect(parseInline('**bold** and *it* and _it_ and `x` and [docs](https://example.com/a)')).toEqual([
      { kind: 'strong', children: [{ kind: 'text', text: 'bold' }] }, { kind: 'text', text: ' and ' },
      { kind: 'em', children: [{ kind: 'text', text: 'it' }] }, { kind: 'text', text: ' and ' },
      { kind: 'em', children: [{ kind: 'text', text: 'it' }] }, { kind: 'text', text: ' and ' },
      { kind: 'code', text: 'x' }, { kind: 'text', text: ' and ' },
      { kind: 'link', href: 'https://example.com/a', children: [{ kind: 'text', text: 'docs' }] },
    ]);
    expect(parseInline('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }]);
    expect(parseInline('<b>hi</b>')).toEqual([{ kind: 'text', text: '<b>hi</b>' }]);
    expect(parseInline('[x](javascript:alert(1))')).toEqual([{ kind: 'text', text: '[x](javascript:alert(1))' }]);
  });

  it('never puts a link inside a link, and keeps underscores inside a word as written', () => {
    expect(parseInline('[https://example.com/a](https://example.com/a)')).toEqual([
      { kind: 'link', href: 'https://example.com/a', children: [{ kind: 'text', text: 'https://example.com/a' }] },
    ]);
    expect(parseInline('[see **https://x.com/b**](https://x.com/c)')).toEqual([
      { kind: 'link', href: 'https://x.com/c', children: [{ kind: 'text', text: 'see ' }, { kind: 'strong', children: [{ kind: 'text', text: 'https://x.com/b' }] }] },
    ]);
    expect(parseInline('my__var__name')).toEqual([{ kind: 'text', text: 'my__var__name' }]);
    expect(parseInline('__bold__ and **bold**')).toMatchObject([{ kind: 'strong' }, { kind: 'text', text: ' and ' }, { kind: 'strong' }]);
  });

  it('turns a bare address into a link showing the host and path', () => {
    expect(parseInline('see https://github.com/example/pull/412.')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'link', href: 'https://github.com/example/pull/412', children: [{ kind: 'text', text: 'github.com/example/pull/412' }] },
      { kind: 'text', text: '.' },
    ]);
  });
});
