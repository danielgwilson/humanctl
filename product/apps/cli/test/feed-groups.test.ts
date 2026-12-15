// feed status counts a waiting item in today's queue groups (lib/hub-store.ts askGroup, :500-505): blocked, then
// decide only with a recommended choice and its reason, then needs words, then review.

import type { PostView } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { groupOf } from '../src/commands/feed.ts';

const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
const post = (blocks: Array<Record<string, unknown>>, over: Partial<PostView> = {}): PostView => ({ kind: 'post', status: 'review', blocks, ...over }) as unknown as PostView;

describe("feed status groups, as today's", () => {
  it('puts an ask in decide only with a recommended choice and its reason', () => {
    expect(groupOf(post([{ type: 'choices', question: 'Q', options: opts, recommended: 'a', why: 'smaller' }]))).toBe('decide');
    expect(groupOf(post([{ type: 'choices', question: 'Q', options: opts, recommended: 'a' }]))).toBe('needs-words');
    expect(groupOf(post([{ type: 'choices', question: 'Q', options: opts, why: 'smaller' }]))).toBe('needs-words');
    expect(groupOf(post([{ type: 'choices', question: 'Q', options: opts }]))).toBe('needs-words');
    // An imported ask with no reason carries why: '' (reads/asks.ts).
    expect(groupOf(post([{ type: 'choices', question: 'Q', options: opts, recommended: 'a', why: '' }], { kind: 'ask' }))).toBe('needs-words');
  });

  it('keeps blocked first, a question in needs words and the rest in review', () => {
    expect(groupOf(post([{ type: 'choices', question: 'Q', options: opts, recommended: 'a', why: 'w' }, { type: 'blocker', text: 'key' }]))).toBe('blocked');
    expect(groupOf(post([{ type: 'text', text: 'x' }], { status: 'blocked' }))).toBe('blocked');
    expect(groupOf(post([{ type: 'question', text: 'Which?' }]))).toBe('needs-words');
    expect(groupOf(post([{ type: 'review', text: 'Look' }]))).toBe('review');
  });
});
