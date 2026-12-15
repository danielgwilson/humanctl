// Terminal labels on agent replies describe marks on the whole post.

import type { ReplyView } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { replyLine } from '../src/commands/posts.ts';

const reply = (x: Partial<ReplyView>): ReplyView => ({ replyId: 'r1', from: 'agent', name: 'Claude', text: 'Pushed', voice: null, at: '2026-12-07T22:00:00.000Z', ...x });

describe('replyLine', () => {
  it('shows the post mark and prefers read when both times are present', () => {
    expect(replyLine(reply({ seenAt: null, readAt: null }))).toBe('2026-12-07 22:00 Claude: Pushed  [no later post read mark]');
    expect(replyLine(reply({ seenAt: '2026-12-07T22:05:00.000Z', readAt: null }))).toBe('2026-12-07 22:00 Claude: Pushed  [post acknowledged 2026-12-07 22:05, no later read mark]');
    expect(replyLine(reply({ seenAt: null, readAt: '2026-12-07T22:10:00.000Z' }))).toBe('2026-12-07 22:00 Claude: Pushed  [post marked read 2026-12-07 22:10]');
    expect(replyLine(reply({ seenAt: '2026-12-07T22:05:00.000Z', readAt: '2026-12-07T22:10:00.000Z' }))).toBe('2026-12-07 22:00 Claude: Pushed  [post marked read 2026-12-07 22:10]');
  });
  it('adds nothing to a reply from the owner or when the server sent no state', () => {
    expect(replyLine(reply({ from: 'human', name: null, text: 'ok' }))).toBe('2026-12-07 22:00 you: ok');
    expect(replyLine(reply({}))).toBe('2026-12-07 22:00 Claude: Pushed');
  });
});
