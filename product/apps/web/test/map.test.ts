// The page's mapping from the server's views to the registry's shapes: times, the who line, settled answers,
// and the Taste row's facts. Board answers and their swipe directions are tested in packages/board.

import { describe, expect, it } from 'vitest';

import type { PostView } from '../src/lib/api';
import { hueOf } from '@humanctl/ui/ios/avatar-tile';
import { boardRow } from '../src/lib/boards';
import { buildLine } from '../src/lib/build';
import { mdOf, snoozeChoices, untilLabel } from '../src/lib/actions';
import { answerable, barTitle, detailsOf, feedOrder, feedPostOf, machineLabel, machineName, noteWords, seeable, withChoicePrompt } from '../src/lib/posts';
import { narrowKey } from '../src/lib/narrow';
import { applyFilter, type FeedType } from '../src/lib/feed-filter';
import { parse, pathOf } from '../src/lib/route';
import { dayTitle, when } from '../src/lib/time';

const now = new Date(2026, 11, 2, 19, 30);
const post = (over: Partial<PostView> = {}): PostView => ({
  key: 'post:mbp/w/p1', kind: 'post', host: 'robins-macbook-pro.local', workspace: 'w', id: 'p1', title: 'Ship it?', summary: null, body: null, agent: null,
  blocks: [{ type: 'choices', question: 'Ship?', options: [{ id: 'yes', label: 'Ship it' }, { id: 'no', label: 'Wait' }] }],
  status: 'review', needsYou: true, seenAt: null, createdAt: new Date(2026, 11, 2, 18, 5).toISOString(), updatedAt: '', answer: null,
  origin: { harness: 'claude', project: 'kiln', session: 's1' }, pinnedAt: null, savedAt: null, replies: [], media: [], machine: null, closed: null, ...over,
});

describe('times', () => {
  it('reads like Mail', () => {
    expect(when(new Date(2026, 11, 2, 19, 29, 30).toISOString(), now)).toBe('Now');
    expect(when(new Date(2026, 11, 2, 18, 5).toISOString(), now)).toBe('6:05 PM');
    expect(when(new Date(2026, 11, 1, 9).toISOString(), now)).toBe('Yesterday');
    expect(when(new Date(2026, 10, 28, 9).toISOString(), now)).toBe('Saturday');
    expect(when(new Date(2026, 10, 3, 9).toISOString(), now)).toBe('Nov 3');
    expect(when(new Date(2025, 10, 3, 9).toISOString(), now)).toBe('Nov 3, 2025');
    expect(dayTitle(now)).toBe('Wednesday evening');
    expect(dayTitle(new Date(2026, 11, 2, 3))).toBe('Wednesday night');
  });
});

describe('posts', () => {
  it('finds every Ask by the same rule as the open screen and keeps existing Posts and Notes filters intact', () => {
    const list = [
      post({ id: 'blocker', blocks: [{ type: 'blocker', text: 'Need a key' }] }),
      post({ id: 'choice' }),
      post({ id: 'reply', blocks: [{ type: 'question', text: 'Where?' }] }),
      post({ id: 'import', kind: 'ask', blocks: [], needsYou: false, closed: { status: 'withdrawn', proceededWith: null, note: null, at: '' } }),
      post({ id: 'answer', needsYou: false, answer: { answerId: 'a', voterId: 'v', choiceId: 'no', note: null, via: 'page', at: '', outcome: 'held' } }),
      post({ id: 'note', kind: 'note', blocks: [], needsYou: false }),
    ].map((p) => ({ p }));
    const ids = (type: FeedType, unread = false) => applyFilter(list, { type, unread, sort: 'new' }).map(({ p }) => p.id);
    expect(ids('ask')).toEqual(['choice', 'reply', 'import', 'answer']);
    expect(ids('ask')).toEqual(list.filter(({ p }) => barTitle(p) === 'Ask').map(({ p }) => p.id));
    expect(ids('ask', true)).toEqual(['choice', 'reply']);
    expect(ids('post')).toEqual(['blocker', 'choice', 'reply', 'answer']);
    expect(ids('note')).toEqual(['note']);
    expect(ids('all')).toEqual(list.map(({ p }) => p.id));
  });

  it('draws the who line, the ask, and the settled answer', () => {
    const fp = feedPostOf(post(), now);
    expect(fp.author).toMatchObject({ agent: 'Claude Code', mark: 'claude', project: { name: 'kiln' }, machine: { name: 'mbp', kind: 'laptop' } });
    expect(fp.needsYou).toBe(true);
    expect(barTitle(post())).toBe('Ask');
    const answered = post({ needsYou: false, answer: { answerId: 'a', voterId: 'robin', choiceId: 'yes', note: 'tonight', via: 'page', at: '', outcome: 'held' } });
    expect(feedPostOf(answered, now)).toMatchObject({ needsYou: false, settled: { text: 'You chose Ship it', note: 'tonight', checked: true } });
    expect(barTitle(answered)).toBe('Ask');
    expect(machineLabel('build-box.internal')).toBe('build-box');
    const noteOnly = post({ needsYou: false, answer: { answerId: 'a', voterId: 'robin', choiceId: null, note: 'later', via: 'page', at: '', outcome: 'held' } });
    expect(feedPostOf(noteOnly, now).settled).toEqual({ text: 'You replied', note: 'later', checked: true });
  });

  const card = (p: PostView, variant: 'row' | 'open') => withChoicePrompt(feedPostOf(p, now, variant), variant);

  it('puts a distinct decision before its choices, keeping the issue title, source and controls', () => {
    const title = '#17 Improve the signup form';
    const source = { type: 'text', text: 'From the factory, about example/garden#17.', role: 'summary' };
    const choice = { type: 'choices', question: 'Should the family stay together?', options: [{ id: 'yes', label: 'Keep together' }, { id: 'no', label: 'Split' }], recommended: 'yes' };
    const ask = post({ title, blocks: [source, choice] });
    for (const variant of ['row', 'open'] as const) {
      const fp = card(ask, variant);
      expect(fp.title).toBe(title);
      expect(fp.blocks).toEqual([source, { type: 'question', text: choice.question }, choice]);
    }
    expect(ask.blocks).toEqual([source, choice]);
  });

  it('reuses the question where it already shows, including CLI summaries and imported asks', () => {
    const title = 'Choose a date';
    const question = 'Which day?';
    const choice = { type: 'choices', question, options: [{ id: 'fri', label: 'Friday' }] };
    const summary = { type: 'text', text: ' Which  day? ', role: 'summary' };
    for (const variant of ['row', 'open'] as const) {
      const blocks = (p: PostView) => card(p, variant).blocks;
      expect(blocks(post({ title, blocks: [summary, choice] }))).toEqual([summary, choice]);
      expect(blocks(post({ title: question, blocks: [summary, choice] }))).toEqual([choice]);
      const imported = { ...choice, question: title };
      expect(blocks(post({ kind: 'ask', title, summary: question, blocks: [imported] }))).toEqual([{ type: 'text', text: question }, imported]);
      const prompt = { type: 'question', text: question };
      expect(blocks(post({ title, blocks: [prompt, choice] }))).toEqual([prompt, choice]);
    }
  });

  it('shows the question on the row even if the open post has it in a later paragraph', () => {
    const intro = { type: 'text', text: 'Two seats left.' };
    const question = 'Reserve them?';
    const second = { type: 'text', text: question };
    const choice = { type: 'choices', question, options: [{ id: 'yes', label: 'Reserve' }] };
    const doc = post({ blocks: [intro, second, choice] });
    expect(card(doc, 'row').blocks).toEqual([intro, second, { type: 'question', text: question }, choice]);
    expect(card(doc, 'open').blocks).toEqual([intro, second, choice]);
    const repeated = post({ title: question, blocks: [second, intro, choice] });
    expect(card(repeated, 'row').blocks).toEqual([choice]);
    expect(card(repeated, 'open').blocks).toEqual([intro, choice]);
    expect(feedPostOf(repeated, now).blocks).toEqual([second, intro, choice]);
  });

  it('shows the outcome of an imported ask closed by its agent', () => {
    const ask = post({ kind: 'ask', needsYou: false, closed: { status: 'withdrawn', proceededWith: 'no', note: null, at: '' } });
    expect(feedPostOf(ask, now)).toMatchObject({ needsYou: false, settled: { text: 'Withdrawn, the agent took Wait', checked: false } });
    expect(barTitle(ask)).toBe('Ask');
  });

  it('puts pinned posts first, newest pin on top, then newest first', () => {
    const a = post({ key: 'a', createdAt: '2026-12-02T01:00:00Z' });
    const b = post({ key: 'b', createdAt: '2026-12-02T03:00:00Z' });
    const c = post({ key: 'c', createdAt: '2026-11-01T00:00:00Z', pinnedAt: '2026-12-01T00:00:00Z' });
    expect(feedOrder([a, b, c]).map((p) => p.key)).toEqual(['c', 'b', 'a']);
  });

  it('gives a note a title from its first sentence and shows the rest once', () => {
    const fp = feedPostOf(post({ kind: 'note', title: null, summary: null, body: 'The import finished cleanly. 4 of 9 formats read.', blocks: [] }), now);
    expect(fp.title).toBe('The import finished cleanly.');
    expect(fp.blocks).toEqual([{ type: 'text', text: '4 of 9 formats read.' }]);
    // Show a short note once as its title.
    const short = feedPostOf(post({ kind: 'note', title: null, summary: null, body: 'Deployed', blocks: [] }), now);
    expect(short).toMatchObject({ title: 'Deployed', blocks: [] });
  });

  it('splits long notes near 70 characters at a word boundary and preserves the rest without ellipses', () => {
    const long = 'Speaker names checked for every recording this week and the ones the voice could not confirm stay open for you';
    const w = noteWords(long);
    expect(w.title).toBe('Speaker names checked for every recording this week and the ones the');
    expect(`${w.title} ${w.text}`).toBe(long);
    expect(noteWords('Short line one\nand a second line.')).toEqual({ title: 'Short line one', text: 'and a second line.' });
    expect(noteWords('')).toEqual({ title: 'Post', text: '' });
  });

  it('shows the summary in the feed and adds the body in the open post', () => {
    const p = post({ title: 'Release notes', summary: 'Three fixes.', body: 'Merged #1 and #2.', blocks: [], needsYou: false, status: 'fyi' });
    expect(feedPostOf(p, now).blocks).toEqual([{ type: 'text', text: 'Three fixes.' }]);
    expect(feedPostOf(p, now, 'open').blocks).toEqual([{ type: 'text', text: 'Three fixes.\n\nMerged #1 and #2.' }]);
    expect(feedPostOf(post({ title: 'Body only', summary: null, body: 'Long body', blocks: [] }), now).blocks).toEqual([]);
    // Posts built with CLI flags follow the same summary and body rules.
    const flags = post({ title: 'Search opens in place', summary: null, body: null, blocks: [{ type: 'text', text: 'In place now.', role: 'summary' }, { type: 'text', text: 'Details.', role: 'body' }, { type: 'link', url: 'https://x.test' }] });
    expect(feedPostOf(flags, now).blocks.map((b) => b.type === 'text' ? b.text : b.type)).toEqual(['In place now.', 'link']);
    expect(feedPostOf(flags, now, 'open').blocks.map((b) => b.type === 'text' ? b.text : b.type)).toEqual(['In place now.', 'Details.', 'link']);
    // A review block that only repeats the title draws nothing; one with its own words draws them.
    const review = (text: string) => feedPostOf(post({ title: 'Three PRs need your merge', summary: null, body: null, blocks: [{ type: 'review', text }, { type: 'link', url: 'https://x.test' }] }), now).blocks.map((b) => b.type);
    expect(review('Three PRs need your merge')).toEqual(['link']);
    expect(review('Merge #41 first')).toEqual(['review', 'link']);
  });

  it('omits the agent name for GitHub and unknown senders', () => {
    const gh = feedPostOf(post({ host: 'github', origin: { harness: 'github', project: 'film-shelf', session: null } }), now).author;
    expect(gh).toMatchObject({ agent: 'github', anonymous: true, mark: 'github', hue: 'gray', project: { name: 'film-shelf' } });
    expect(gh.machine).toBeUndefined();
    const unknown = feedPostOf(post({ host: 'robins-macbook-pro-test', origin: { harness: 'unknown', project: null, session: null } }), now).author;
    expect(unknown).toMatchObject({ agent: 'robins-macbook-pro-test', anonymous: true, mark: 'spark', machine: { name: 'mbp-test' } });
    const named = feedPostOf(post({ agent: 'codex-reviewer', origin: { harness: 'openclaw', project: null, session: null } }), now).author;
    expect(named).toMatchObject({ agent: 'codex-reviewer', mark: 'codex' });
    expect(named.anonymous).toBeUndefined();
  });

  it('uses Post or Ask in the title bar and allows Seen only on pending posts without a question', () => {
    const review = post({ blocks: [{ type: 'review', text: 'Look at the diff' }], status: 'review' });
    expect(barTitle(review)).toBe('Post');
    expect(barTitle(post({ blocks: [{ type: 'blocker', text: 'Need a key' }], status: 'blocked' }))).toBe('Post');
    expect(seeable(review)).toBe(true);
    expect(seeable(post())).toBe(false);
    expect(seeable(post({ kind: 'note', blocks: [], needsYou: true }))).toBe(true);
    expect(seeable(post({ kind: 'ask', blocks: [], needsYou: true }))).toBe(false);
  });
});

describe('picture sets', () => {
  it("lays out image sets using stored dimensions and falls back to an aspect ratio of 1.6", () => {
    const p = post({
      blocks: [{ type: 'images', paths: ['a.png', 'b.png', 'c.png'] }],
      media: [{ id: 'a.png', type: 'image', title: null, w: 1200, h: 2600 }, { id: 'b.png', type: 'image', title: null, w: 1000, h: 1000 }],
    });
    const b = feedPostOf(p, new Date()).blocks.find((x) => x.type === 'images');
    expect(b && b.type === 'images' ? b.aspects?.map((a) => Number(a.toFixed(3))) : null).toEqual([0.462, 1, 1.6]);
  });
});

describe('posts, settling', () => {
  it('treats text as an answer on asks and a reply on reviews or blocked posts', () => {
    expect(answerable(post())).toBe(true);
    expect(answerable(post({ blocks: [{ type: 'question', text: 'Which name?' }] }))).toBe(true);
    expect(answerable(post({ blocks: [{ type: 'review', text: 'Read the diff' }] }))).toBe(false);
    expect(answerable(post({ blocks: [{ type: 'blocker', text: 'Need a key' }], status: 'blocked' }))).toBe(false);
  });

  it("uses the machine name or falls back to the short host name", () => {
    expect(machineName(new Map(), 'robins-macbook-pro.local')).toBe('mbp');
    expect(machineName(new Map([['robins-macbook-pro.local', 'Studio']]), 'robins-macbook-pro.local')).toBe('Studio');
    expect(machineName(new Map(), 'studio')).toBe('studio');
  });

  it('shows Unblocks after an ask closes, preferring the choices block over imported details', () => {
    const answer = { answerId: 'a', voterId: 'robin', choiceId: 'yes', note: null, via: 'page' as const, at: '', outcome: 'held' as const };
    const facts = (p: PostView, v: 'row' | 'open'): string[] => feedPostOf(p, new Date(), v).blocks.map((b) => (b.type === 'check' ? `check ${b.what}: ${b.result}` : b.type)).filter((x) => x === 'choices' || x.startsWith('check'));
    // On imported asks, insert details.unblocks before the choices only after an answer.
    const imported = { kind: 'ask' as const, details: { reason: null, unblocks: 'the booking flow', whyNow: null, ifIgnored: null } };
    expect(facts(post(imported), 'row')).toEqual(['choices']);
    for (const v of ['row', 'open'] as const) expect(facts(post({ ...imported, needsYou: false, answer }), v)).toEqual(['check Unblocks: the booking flow', 'choices']);
    // A new ask (the choices block's unblocks), closed: the same row; the choices block's line wins over details.
    const fresh = post({ needsYou: false, closed: { status: 'withdrawn', proceededWith: null, note: null, at: '' }, details: { reason: null, unblocks: 'older', whyNow: null, ifIgnored: null },
      blocks: [{ type: 'choices', question: 'Ship?', options: [{ id: 'yes', label: 'Ship it' }], unblocks: 'the Tuesday test' }] });
    expect(facts(fresh, 'open')).toEqual(['check Unblocks: the Tuesday test', 'choices']);
    expect(detailsOf(fresh)[0]).toEqual(['Unblocks', 'the Tuesday test']);
  });

  it('indicates when a later post settled an earlier one', () => {
    const p = post({ blocks: [{ type: 'review', text: 'Read the diff' }], needsYou: false, supersededAt: '2026-12-02T10:00:00Z' });
    expect(feedPostOf(p, now).settled).toEqual({ text: 'Settled by a later post', checked: false });
  });

  it('shows a board glyph for a board row inside a post', () => {
    const p = post({ blocks: [{ type: 'board', boardId: 'icons', cards: 12 }], needsYou: false });
    expect(feedPostOf(p, now).blocks).toContainEqual({ type: 'page', path: 'icons.board', url: '/taste/icons', title: 'Open board · 12 cards', board: true });
  });
});

describe('narrowing', () => {
  it('keys feed filters by project, machine or an agent on a specific machine and session', () => {
    const p = post({ host: 'studio-macbook-pro', origin: { harness: 'claude-code', project: 'Kiln', session: 's1' } });
    expect(narrowKey(p, 'project')).toBe('kiln');
    expect(narrowKey(p, 'machine')).toBe('studio-macbook-pro');
    expect(narrowKey(p, 'agent')).toBe('studio-macbook-pro/s1/claude code');
    expect(narrowKey(post({ origin: { harness: 'codex', project: 'fleet', session: null } }), 'project')).toBe('');
    expect(narrowKey(post({ workspace: 'kiln-a41c07', origin: { harness: 'codex', project: null, session: null } }), 'agent')).toBe('robins-macbook-pro.local/kiln-a41c07/codex');
  });
});

describe('post actions', () => {
  it("copies a hidden post's attached files with ?hidden=1, as the page loads them (lib/posts.ts fileUrl)", () => {
    const media = [{ id: 'shots/a.png', type: 'image', title: 'Shot', w: null, h: null }];
    expect(mdOf(post({ host: 'mac', workspace: 'w', media }), 'T', '')).toContain('[Shot](/api/files/mac/w/shots/a.png)');
    expect(mdOf(post({ host: 'mac', workspace: 'w', media, hidden: true }), 'T', '')).toContain('[Shot](/api/files/mac/w/shots/a.png?hidden=1)');
  });

  it("copies replies with local dates and puts voice duration before the transcript", () => {
    const at = '2026-12-02T21:30:00Z';
    const p = post({ replies: [{ replyId: 'r1', from: 'human', name: null, text: 'Ship it after lunch', at, voice: { id: 'v', seconds: 7.4, peaks: '' } }] });
    const md = mdOf(p, 'T', '');
    expect(md).toContain(`**You** (${new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}): [voice note 0:07] Ship it after lunch`);
  });

  it('folds a snoozed post, excludes it from Needs you and returns it to the top when it wakes', () => {
    const asleep = post({ snoozedUntil: new Date(now.getTime() + 3_600_000).toISOString() });
    expect(feedPostOf(asleep, now)).toMatchObject({ needsYou: false, snoozedUntil: '8:30 PM' });
    const wake = new Date(now.getTime() - 2 * 3600 * 1000).toISOString();
    const back = post({ key: 'b', createdAt: '2026-11-20T00:00:00Z', snoozedUntil: wake });
    const fresh = post({ key: 'f', createdAt: '2026-11-30T00:00:00Z' });
    expect(feedPostOf(back, now).woke).toBe(true);
    expect(feedOrder([fresh, back], now.getTime()).map((p) => p.key)).toEqual(['b', 'f']);
    // The WOKE_SHOWN_MS tag expires after 12 hours. The post keeps its place at the top.
    const later = new Date(Date.parse(wake) + 13 * 3600 * 1000);
    expect(feedPostOf(back, later).woke).toBeUndefined();
    expect(feedOrder([fresh, back], later.getTime()).map((p) => p.key)).toEqual(['b', 'f']);
  });

  it("lists ask details before the machine, repository, session, folder and agent", () => {
    const ask = post({ kind: 'ask', host: 'studio-macbook-pro', machine: { name: 'Studio', color: null }, details: { unblocks: 'The deposit flow', whyNow: 'Classes open Friday', ifIgnored: null, reason: 'Fewer no-shows' },
      origin: { harness: 'claude-code', project: 'kiln', session: 's1', repo: 'pottery', cwd: '/home/dev/code/kiln' } });
    expect(detailsOf(ask)).toEqual([
      ['Unblocks', 'The deposit flow'], ['Why now', 'Classes open Friday'], ['Why the default', 'Fewer no-shows'],
      ['Machine', 'Studio (studio-macbook-pro)'], ['Kind', 'MacBook Pro'], ['Repository', 'pottery'], ['Session', 's1'], ['Folder', '~/code/kiln'], ['Agent', 'Claude Code'],
    ]);
    expect(detailsOf(post({ host: 'github', origin: { harness: 'github', project: 'film-shelf', session: null } }))).toEqual([]);
    // Read the reason from the choices block and show it after If ignored.
    const asked = post({ kind: 'post', host: 'github', origin: { harness: 'github', project: 'kiln', session: null },
      blocks: [{ type: 'choices', question: 'Deposit?', options: [{ id: 'a', label: '$25' }, { id: 'b', label: 'None' }], recommended: 'a', why: 'Fewer no-shows' }] });
    expect(detailsOf(asked)).toEqual([['Why the default', 'Fewer no-shows']]);
    // Each detail can stand alone. A reason can appear without a recommended choice.
    const plain = post({ kind: 'post', host: 'github', origin: { harness: 'github', project: 'kiln', session: null },
      blocks: [{ type: 'choices', question: 'Vendor?', options: [{ id: 'a', label: 'Ours' }, { id: 'b', label: 'Theirs' }], why: 'no new dependency', unblocks: 'the checkout page', whyNow: 'launch is Friday', ifIgnored: 'we ship ours' }] });
    expect(detailsOf(plain)).toEqual([['Unblocks', 'the checkout page'], ['Why now', 'launch is Friday'], ['If ignored', 'we ship ours'], ['Why the default', 'no new dependency']]);
  });

  it('keeps an ask\'s reason and Unblocks out of the body when they ride on the choices block', () => {
    // ask create --reason R --unblocks U with no --recommended: the choices block's why and unblocks. The choices view
    // (AskText in packages/ui/src/blocks/answer-buttons.tsx) draws neither, so neither is in the body.
    const choices = { type: 'choices', question: 'Blue or green?', options: [{ id: 'a', label: 'Blue' }, { id: 'b', label: 'Green' }], why: 'matches the logo', unblocks: 'the new logo' };
    const ask = post({ title: 'Pick a color?', blocks: [{ type: 'text', text: 'Blue or green?', role: 'summary' }, choices] });
    for (const variant of ['row', 'open'] as const) {
      const words = JSON.stringify(feedPostOf(ask, now, variant).blocks.filter((x) => x.type !== 'choices'));
      expect(words, variant).not.toMatch(/matches the logo|the new logo/);
    }
  });

  it("offers snooze choices by time of day and formats the wake time for the menu", () => {
    const morning = new Date(2026, 11, 2, 7, 0);
    expect(snoozeChoices(morning).map((c) => c.label)).toEqual(['In 1 hour', 'This morning', 'This evening', 'Tomorrow', 'Next week']);
    expect(snoozeChoices(now).map((c) => c.label)).toEqual(['In 1 hour', 'Tomorrow', 'Next week']);
    expect(untilLabel(new Date(2026, 11, 3, 9).toISOString(), now)).toBe('tomorrow 9:00 AM');
  });
});

describe('boards', () => {
  it('writes the Taste row facts', () => {
    const base = { boardId: 'b', title: 'Icons', summary: null, host: 'mac', agent: null, createdAt: '', updatedAt: '', project: 'tidepool', lastVoteAt: null, sitting: 1, sittings: 1, later: 0, fresh: null, change: null, openedAt: null } as const;
    expect(boardRow({ ...base, cards: 50, voted: 22, waiting: 28 }, now)).toMatchObject({ facts: '50 cards · 28 to go', progress: { done: 22, total: 50 } });
    expect(boardRow({ ...base, cards: 24, voted: 0, waiting: 24 }, now).facts).toBe('24 cards · Not started');
    expect(boardRow({ ...base, cards: 1, voted: 1, waiting: 0 }, now).facts).toBe('1 card · Done');
    expect(boardRow({ ...base, cards: 50, voted: 22, waiting: 28, lastVoteAt: new Date(2026, 11, 1, 17, 10).toISOString() }, now).facts).toBe('50 cards · 28 to go · last vote yesterday');
    // Lead with the round number and measure progress for the open round.
    expect(boardRow({ ...base, cards: 24, voted: 4, waiting: 8, sitting: 1, sittings: 2, later: 12 }, now)).toMatchObject({ facts: 'Round 1 of 2 · 8 to go', progress: { done: 4, total: 12 } });
    expect(boardRow({ ...base, cards: 24, voted: 12, waiting: 0, sitting: 1, sittings: 2, later: 12 }, now).facts).toBe('Round 1 done · 12 more');
    expect(boardRow({ ...base, cards: 24, voted: 24, waiting: 0, sitting: 2, sittings: 2, later: 0 }, now).facts).toBe('24 cards · Done');
    // Use the repository color even when --project names a different project.
    expect(boardRow({ ...base, cards: 1, voted: 0, waiting: 1, project: 'website', repo: 'kiln' }, now).hue).toBe(hueOf('kiln'));
    expect(boardRow({ ...base, cards: 1, voted: 0, waiting: 1, project: 'website', repo: null }, now).hue).toBe(hueOf(''));
    // Lead with the highlighted change summary on an updated board.
    const change = { at: '2026-12-01T00:00:00.000Z', added: 5, changed: 0, removed: 0, sections: 0 };
    expect(boardRow({ ...base, cards: 24, voted: 10, waiting: 14, fresh: 'updated', change }, now).change).toBe('5 new cards');
    expect(boardRow({ ...base, cards: 24, voted: 10, waiting: 14, fresh: 'updated', change: { ...change, added: 0, changed: 1 } }, now).change).toBe('1 card changed');
    expect(boardRow({ ...base, cards: 24, voted: 10, waiting: 14, fresh: null, change }, now).change).toBeUndefined();
  });
});

describe('addresses', () => {
  it('reads and writes every screen', () => {
    for (const p of ['/', '/taste', '/taste?profile=1', '/taste/b1', '/i/mac/w/p1']) expect(pathOf(parse(p))).toBe(p);
    expect(parse('/taste?profile=1')).toEqual({ screen: 'taste', profile: true });
    // humanctl login's page: the code in any case, back as typed by the machine.
    expect(parse('/link/kdqx-7hmp')).toEqual({ screen: 'link', code: 'KDQX-7HMP' });
    expect(pathOf({ screen: 'link', code: 'KDQX-7HMP' })).toBe('/link/KDQX-7HMP');
    expect(parse('/link')).toEqual({ screen: 'feed' });
    expect(parse('/taste?profile=0')).toEqual({ screen: 'taste' });
    expect(parse('/taste/b1?run=c1,c%202')).toEqual({ screen: 'board', boardId: 'b1', run: ['c1', 'c 2'] });
    expect(pathOf({ screen: 'board', boardId: 'b1', run: ['c1', 'c 2'] })).toBe('/taste/b1?run=c1,c%202');
    expect(parse('/taste/b1?run=')).toEqual({ screen: 'board', boardId: 'b1' });
    expect(parse('/taste/b1?view=board')).toEqual({ screen: 'board', boardId: 'b1', view: 'grid' });
    expect(pathOf({ screen: 'board', boardId: 'b1', view: 'grid' })).toBe('/taste/b1?view=board');
    expect(parse('/i/mac/w/p%201')).toEqual({ screen: 'feed', post: { host: 'mac', workspace: 'w', id: 'p 1' } });
  });
});

describe("Settings' Version", () => {
  it('names the commit, with its date when the build has one', () => {
    expect(buildLine('baseline', '2026-12-03T05:00:00+00:00')).toBe(`baseline · ${new Date('2026-12-03T05:00:00Z').toLocaleDateString([], { dateStyle: 'medium' })}`);
    expect(buildLine('dev', '')).toBe('dev');
  });
});
