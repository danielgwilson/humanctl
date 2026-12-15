// Cmd K or Ctrl K toggles the command palette from Feed and Taste, including from a focused field.
// Show actions first for an empty query. For a search, lead with matching posts, project and machine
// filters, then boards and actions. Only offer posts and boards visible in the current view.
//
// The ? key toggles keyboard help. Escape dismisses one layer at a time, starting with the palette
// or help, then search and its scope. The / key opens feed search.

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { KeySheet } from '@humanctl/ui/blocks/key-sheet';
import { Palette, type PaletteIcon, type PaletteRow } from '@humanctl/ui/blocks/palette';
import { hueOf } from '@humanctl/ui/ios/avatar-tile';

import { track } from '../lib/analytics';
import { type BoardSummary, type PostView } from '../lib/api';
import { boardRow } from '../lib/boards';
import { swipeGet, swipeSet, themeGet, themeSet, THEME_LABEL, type SwipeKind } from '../lib/appearance';
import { KEY_COLUMNS, MOD } from '../lib/keys';
import { authorOf, feedOrder, feedPostOf } from '../lib/posts';
import { back, go, useRoute } from '../lib/route';
import { narrowKey, narrowState, narrowTap } from '../lib/narrow';
import { endSearch, machineOf, openSearch, searchOn, searchState, searchTerms, setScope, matchesTerms, useBoardHits } from '../lib/search';
import { when } from '../lib/time';
import { hidePost } from './hidden';
import { openSettings } from './settings';
import { archivePost, archivedNow, notInterested, readNow, setRead } from '../lib/archive';

/** Names of swipe styles in the palette. */
const SWIPE_KINDS: ReadonlyArray<readonly [SwipeKind, string]> = [['tray', 'two buttons'], ['sides', 'one action a side'], ['blocks', 'two blocks']];

type Row = PaletteRow & { run: () => void; more?: boolean; words?: string };

export interface PaletteScreenProps {
  posts: PostView[] | null;
  boards: BoardSummary[] | null;
  /** The Needs you count. */
  needsYou: number;
  onUpdate: (p: PostView) => void;
  /** Keep the palette closed while the media viewer is open. */
  viewerOpen?: boolean;
  onOpenChange: (open: boolean) => void;
}

const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);

export function PaletteScreen({ posts, boards, needsYou, onUpdate, onOpenChange, viewerOpen = false }: PaletteScreenProps): ReactElement {
  const route = useRoute();
  const [open, setOpen] = useState(false);
  const [byKey, setByKey] = useState(false);
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const [ctx, setCtx] = useState<string | null>(null);
  const [keys, setKeys] = useState<{ open: boolean; byKey: boolean }>({ open: false, byKey: false });
  useLayoutEffect(() => {
    onOpenChange(open || keys.open);
    return () => onOpenChange(false);
  }, [open, keys.open, onOpenChange]);
  const backTo = useRef<Element | null>(null);

  // Search cards and notes without requesting hidden boards.
  const inside = useBoardHits(open ? query : '', false);
  const list = feedOrder(posts ?? []);
  const openPost = route.screen === 'feed' && route.post ? list.find((p) => p.host === route.post?.host && p.workspace === route.post.workspace && p.id === route.post.id) : undefined;
  const ctxPost = ctx ? list.find((p) => p.key === ctx) : undefined;

  const toFeed = (): void => {
    if (route.screen === 'feed' && route.post) back({ screen: 'feed' });
    else if (route.screen !== 'feed') go({ screen: 'feed' }, 'replace');
  };

  // Build rows for the current context and query.
  const rows = ((): Row[] => {
    const terms = searchTerms(query);
    const hit = (text: string): boolean => terms.every((t) => text.toLowerCase().includes(t));
    const s = searchState();
    const A: Row[] = [];
    const glyph = (name: Extract<PaletteIcon, { kind: 'glyph' }>['name']): PaletteIcon => ({ kind: 'glyph', name });
    if (ctxPost) {
      const t = feedPostOf(ctxPost).title;
      // Match the read and archive actions in the post menu.
      const read = readNow(ctxPost);
      A.push({ group: 'Actions', label: read ? 'Mark as unread' : 'Mark as read', sub: t, icon: read ? { kind: 'dot' } : glyph('bubble'), hint: { keys: ['S'] }, words: 'read unread new seen', run: () => void setRead(ctxPost, !read, 'toggle', onUpdate, 'menu') });
      const leaveOpen = (): void => { if (route.screen === 'feed' && route.post) back({ screen: 'feed' }); };
      if (archivedNow(ctxPost)) A.push({ group: 'Actions', label: 'Unarchive', sub: t, icon: glyph('archive'), hint: { keys: ['E'] }, words: 'unarchive archived restore', run: () => void archivePost(ctxPost, false, onUpdate, { via: 'menu' }) });
      else A.push({ group: 'Actions', label: 'Archive', sub: t, icon: glyph('archive'), hint: { keys: ['E'] }, words: 'archive done remove', run: () => { void archivePost(ctxPost, true, onUpdate, { via: 'menu' }); leaveOpen(); } });
      if (!ctxPost.notInterestedAt) A.push({ group: 'Actions', label: 'Not interested', sub: t, icon: glyph('close'), words: 'not interested less', more: true, run: () => { void notInterested(ctxPost, true, onUpdate, { via: 'menu' }); leaveOpen(); } });
      // When Hidden is off, close the open post before hiding it.
      A.push({ group: 'Actions', label: ctxPost.hidden ? 'Unhide post' : 'Hide post', sub: t, icon: glyph('eyeOff'), words: 'hide hidden', more: true, run: () => void hidePost(ctxPost, !ctxPost.hidden, () => { if (route.screen === 'feed' && route.post) back({ screen: 'feed' }); }) });
    }
    A.push({ group: 'Actions', label: 'Search the feed', icon: glyph('search'), hint: { keys: ['/'] }, words: 'search find filter', run: () => { toFeed(); openSearch(); } });
    A.push({ group: 'Actions', label: s.scope === 'saved' ? 'Show all posts' : 'Saved posts', icon: glyph('bookmark'), words: 'saved bookmarks list', run: () => { toFeed(); if (s.scope === 'saved') endSearch(); else openSearch('saved'); } });
    A.push({ group: 'Actions', label: s.scope === 'pinned' ? 'Show all posts' : 'Pinned posts', icon: glyph('pin'), words: 'pinned pins list', more: true, run: () => { toFeed(); if (s.scope === 'pinned') endSearch(); else openSearch('pinned'); } });
    A.push({ group: 'Actions', label: s.scope === 'archived' ? 'Show all posts' : 'Archived posts', icon: glyph('archive'), words: 'archived archive list', more: true, run: () => { toFeed(); if (s.scope === 'archived') endSearch(); else openSearch('archived'); } });
    if (needsYou) A.push({ group: 'Actions', label: s.scope === 'needs' ? 'Show all posts' : 'Posts that need you', icon: glyph('bubble'), hint: { text: String(needsYou) }, words: 'needs you waiting asks', run: () => { toFeed(); setScope(s.scope === 'needs' ? 'all' : 'needs'); window.scrollTo(0, 0); } });
    A.push({ group: 'Actions', label: 'Go to Feed', icon: { kind: 'tab', name: 'feed' }, words: 'feed tab', more: route.screen === 'feed' && !route.post, run: toFeed });
    A.push({ group: 'Actions', label: 'Go to Taste', icon: { kind: 'tab', name: 'taste' }, words: 'taste boards tab', more: route.screen === 'taste', run: () => go({ screen: 'taste' }, 'replace') });
    (['light', 'dark', 'auto'] as const).forEach((th) => A.push({ group: 'Actions', label: `Appearance: ${THEME_LABEL[th]}`, icon: glyph(th === 'light' ? 'themeLight' : th === 'dark' ? 'themeDark' : 'themeAuto'), words: `appearance theme ${th}`, more: true, ...(themeGet() === th ? { hint: { text: 'On' } } : {}), run: () => themeSet(th) }));
    SWIPE_KINDS.forEach(([k, words]) => A.push({ group: 'Actions', label: `Swipe on a post: ${words}`, icon: glyph('more'), words: `swipe gesture setting ${k}`, more: true, ...(swipeGet() === k ? { hint: { text: 'On' } } : {}), run: () => swipeSet(k) }));
    A.push({ group: 'Actions', label: 'Settings', icon: glyph('gear'), hint: { keys: [MOD, ','] }, words: 'settings preferences appearance theme accent color', more: route.screen === 'settings', run: () => openSettings(route, false) });
    A.push({ group: 'Actions', label: 'Keyboard shortcuts', icon: { kind: 'text', text: '?' }, hint: { keys: ['?'] }, words: 'keys shortcuts help', run: () => showKeys(true, false) });
    const actions = A.filter((a) => (terms.length ? hit(`${a.label} ${a.words ?? ''}`) : !a.more));
    const now = new Date();
    const posted = list.filter((p) => matchesTerms(p, terms)).slice(0, terms.length ? 7 : 4).map((p): Row => {
      const author = authorOf(p);
      const m = machineOf(p);
      return {
        group: 'Posts', label: feedPostOf(p).title,
        sub: [`${author.agent}${author.project ? ` in ${author.project.name}` : ''}`, m ? m.label : '', when(p.createdAt, now)].filter(Boolean).join(' · '),
        icon: { kind: 'tile', mark: author.mark, hue: author.hue }, ...(p.needsYou ? { hint: { text: 'Needs you' } } : {}),
        run: () => go({ screen: 'feed', post: { host: p.host, workspace: p.workspace, id: p.id } }),
      };
    });
    // Include archived boards only for typed queries and label them Archived.
    const boarded = (boards ?? []).filter((b) => (terms.length ? hit(`${b.title} ${b.project ?? ''} ${(b.tags ?? []).join(' ')} board`) : !b.archived)).slice(0, terms.length ? 5 : 3).map((b): Row => ({
      group: 'Boards', label: b.title, sub: boardRow(b, now).facts, icon: { kind: 'tile', mark: 'board', hue: hueOf(b.project ?? '') },
      // Push a history entry so Back returns to the originating Feed or Taste screen.
      run: () => go({ screen: 'board', boardId: b.boardId }),
    }));
    const insideRows = inside.slice(0, 4).map((h): Row => ({
      group: 'Boards', label: h.cardTitle ?? h.text, sub: `${h.kind === 'note' ? 'Your note · ' : ''}On ${h.boardTitle}`,
      icon: { kind: 'tile', mark: 'board', hue: hueOf((boards ?? []).find((b) => b.boardId === h.boardId)?.repo ?? '') },
      run: () => go({ screen: 'board', boardId: h.boardId }),
    }));
    // Typed words can also name a project or a machine: one row each narrows the feed to it.
    const narrows: Row[] = [];
    if (terms.length) {
      // Each narrows as the who line does (lib/narrow.ts): a project by its name in lower case, a machine by its host.
      const seenNames = new Map<string, { by: 'project' | 'machine'; v: string; label: string; text: string; icon: PaletteIcon }>();
      for (const p of list) {
        const a = authorOf(p);
        const m = machineOf(p);
        if (a.project && !seenNames.has(`p:${a.project.name.toLowerCase()}`)) seenNames.set(`p:${a.project.name.toLowerCase()}`, { by: 'project', v: a.project.name.toLowerCase(), label: `Posts in ${a.project.name}`, text: `${a.project.name} project`, icon: { kind: 'tile', mark: a.mark, hue: a.hue } });
        if (m && !seenNames.has(`m:${m.host}`)) seenNames.set(`m:${m.host}`, { by: 'machine', v: m.host, label: `Posts from ${m.label}`, text: `${m.label} ${m.host} ${m.full} machine`, icon: { kind: 'glyph', name: m.kind } });
      }
      for (const n of seenNames.values()) {
        if (!hit(n.text)) continue;
        const c = list.filter((p) => narrowKey(p, n.by) === n.v).length;
        narrows.push({
          group: 'Narrow the feed', label: n.label, sub: `${c} ${c === 1 ? 'post' : 'posts'}`, icon: n.icon,
          run: () => {
            toFeed();
            const cur = narrowState();
            if (!(cur && cur.by === n.by && cur.v === n.v)) narrowTap({ by: n.by, v: n.v });
          },
        });
      }
    }
    // Lead with actions for an empty query and matching posts for a search.
    return [...(terms.length ? posted : actions), ...narrows.slice(0, 4), ...boarded, ...(terms.length ? insideRows : []), ...(terms.length ? actions : posted)];
  })();

  const at = Math.min(sel, Math.max(0, rows.length - 1));

  function closePalette(keepFocus = false): void {
    if (!open) return;
    setOpen(false);
    const f = document.activeElement;
    if (f instanceof HTMLElement && f.closest('[data-slot="palette"]')) f.blur();
    const b = backTo.current;
    if (!keepFocus && b instanceof HTMLElement && b.isConnected) b.focus({ preventScroll: true });
  }
  function openPalette(key: boolean): void {
    if (viewerOpen) return;
    setKeys((k) => ({ ...k, open: false }));
    const cur = document.activeElement instanceof Element ? document.activeElement.closest('[data-slot="post-card"][data-id]') : null;
    const c = openPost?.key ?? cur?.getAttribute('data-id') ?? null;
    setCtx(c);
    backTo.current = document.activeElement;
    setQuery('');
    setSel(0);
    setByKey(key);
    setOpen(true);
    track('palette_opened', { by_key: key, with_post: Boolean(c) });
  }
  function showKeys(on: boolean | undefined, key: boolean): void {
    setKeys((k) => {
      const next = on === undefined ? !k.open : on;
      if (next === k.open) return k;
      if (next) track('keys_shown', { by_key: key });
      return { open: next, byKey: key };
    });
    if (on !== false) setOpen(false);
  }
  function run(i: number): void {
    const r = rows[i];
    if (!r) return;
    track('palette_ran', { group: r.group });
    // A post's own actions leave the focus on the post; a jump moves it.
    closePalette(r.group !== 'Actions' || !ctxPost);
    r.run();
  }

  // Capture shortcuts on window so an open panel handles Escape first.
  const live = useRef({ open, keys: keys.open, route, closePalette, openPalette, showKeys });
  live.current = { open, keys: keys.open, route, closePalette, openPalette, showKeys };
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const L = live.current;
      const stop = (): void => { e.preventDefault(); e.stopImmediatePropagation(); };
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { stop(); if (L.open) L.closePalette(); else L.openPalette(true); return; }
      if (L.keys && e.key === 'Escape') { stop(); L.showKeys(false, true); return; }
      if (L.open) {
        if (e.key === 'Escape') { stop(); L.closePalette(); }
        return;
      }
      const inField = typing(e.target);
      if (e.key === '?' && !mod && !e.altKey && !inField) { stop(); L.showKeys(undefined, true); return; }
      if (mod || e.altKey || inField) return;
      const onFeed = L.route.screen === 'feed' && !L.route.post;
      // One thing per press: the search and its scope, then whatever another listener clears.
      if (e.key === 'Escape' && onFeed && (searchOn() || searchState().scope !== 'all')) { stop(); endSearch(); return; }
      if (e.key === '/' && onFeed) { stop(); openSearch(); }
    };
    // An outside tap dismisses the panel and consumes the tap.
    const onClick = (e: MouseEvent): void => {
      const L = live.current;
      if (!L.open && !L.keys) return;
      const t = e.target instanceof Element ? e.target : null;
      if (L.keys) {
        if (!t?.closest('[data-slot="key-sheet"]')) { e.preventDefault(); e.stopPropagation(); L.showKeys(false, false); }
        return;
      }
      if (!t?.closest('[data-slot="palette"]')) { e.preventDefault(); e.stopPropagation(); L.closePalette(); }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('click', onClick, true);
    };
  }, []);

  return (
    <>
      <Palette
        open={open}
        byKey={byKey}
        query={query}
        onQuery={(q) => { setQuery(q); setSel(0); }}
        rows={rows}
        selected={at}
        onSelect={setSel}
        onRun={run}
        onClose={() => closePalette()}
      />
      <KeySheet open={keys.open} byKey={keys.byKey} columns={KEY_COLUMNS} />
    </>
  );
}
