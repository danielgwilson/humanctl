// Check which responses lib/feed-copy.ts caches and which posts can appear on first paint.

import { describe, expect, it } from 'vitest';

import { hiddenFilterMake } from '@humanctl/api/hidden-filter';

import type { PostView } from '../src/lib/api';
import { nextFeedCopy, visibleFeedCopy, type FeedCopy } from '../src/lib/feed-copy';

const post = (key: string, over: Partial<PostView> = {}): PostView => ({ key, blocks: [], needsYou: false, answer: null, ...over }) as PostView;

describe('the feed copy', () => {
  it('waits for a fresh copy before offering a cached question from an older server', () => {
    const ask = post('ask:h/w/old', { kind: 'ask', needsYou: true, blocks: [] });
    const current = { ...ask, key: 'ask:h/w/current', questionVersion: 'v' };
    const had: FeedCopy = { v: 2, feed: [ask, current], needsYou: 2 };
    expect(visibleFeedCopy(had, '0.')).toEqual({ v: 2, feed: [current], needsYou: 1 });
  });

  it('keeps a plain read, never a hidden post, and writes nothing while hidden things show', () => {
    const plain = nextFeedCopy({ feed: [post('post:a'), post('post:b')], needsYou: 1 }, false, null);
    expect(plain).toEqual({ v: 2, feed: [post('post:a'), post('post:b')], needsYou: 1 });
    const had: FeedCopy = { v: 2, feed: [post('post:a'), post('post:b')], needsYou: 1 };
    // Skip writes with Hidden on or hidden posts present. Discard a copy containing a newly hidden post.
    expect(nextFeedCopy({ feed: [post('post:a'), post('post:h', { hidden: true })], needsYou: 1 }, true, had)).toBeUndefined();
    expect(nextFeedCopy({ feed: [post('post:a'), post('post:b', { hidden: true })], needsYou: 1 }, true, had)).toBeNull();
    expect(nextFeedCopy({ feed: [post('post:a'), post('post:b', { hidden: true })], needsYou: 1 }, false, had)).toBeNull();
    expect(nextFeedCopy({ feed: [], needsYou: 0 }, false, had)).toBeNull();
    expect((nextFeedCopy({ feed: Array.from({ length: 60 }, (_, i) => post(`post:${i}`)), needsYou: 0 }, false, null) as FeedCopy).feed).toHaveLength(40);
  });

  it('drops what the filter says is hidden, and takes its waiting posts off the needs-you count', () => {
    const had: FeedCopy = { v: 2, feed: [post('post:a', { needsYou: true }), post('post:b', { needsYou: true }), post('post:c')], needsYou: 5 };
    const f = hiddenFilterMake(['post:b', 'post:c']);
    expect(visibleFeedCopy(had, f)).toEqual({ v: 2, feed: [post('post:a', { needsYou: true })], needsYou: 4 });
    expect(visibleFeedCopy(had, '0.')).toBe(had);
  });
});
