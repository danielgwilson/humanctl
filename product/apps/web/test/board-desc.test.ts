// A card's description: its first line is the summary when it is short and plain (packages/ui blocks/board-details.tsx).
import { describe, expect, it } from 'vitest';
import { splitDesc } from '@humanctl/ui/blocks/board-details';

describe('splitDesc', () => {
  it('takes a short first line as the summary and the rest as the body', () => {
    expect(splitDesc('Three arcs.\n\n- one\n- two')).toEqual({ summary: 'Three arcs.', body: '- one\n- two' });
  });
  it('makes a one-line description the summary alone', () => {
    expect(splitDesc('Three arcs on a warm square.')).toEqual({ summary: 'Three arcs on a warm square.' });
  });
  it('keeps a long first line, a bullet or a fence as body', () => {
    const long = 'word '.repeat(40).trim();
    expect(splitDesc(long)).toEqual({ body: long });
    expect(splitDesc('- one\n- two')).toEqual({ body: '- one\n- two' });
    expect(splitDesc('```\ncode\n```')).toEqual({ body: '```\ncode\n```' });
  });
  it('keeps a wrapped first paragraph, a heading and a quote as body', () => {
    expect(splitDesc('Three arcs on\na warm square.\n\n- one')).toEqual({ body: 'Three arcs on\na warm square.\n\n- one' });
    expect(splitDesc('# Title\n\ntext')).toEqual({ body: '# Title\n\ntext' });
    expect(splitDesc('> quoted\n\ntext')).toEqual({ body: '> quoted\n\ntext' });
  });
});
