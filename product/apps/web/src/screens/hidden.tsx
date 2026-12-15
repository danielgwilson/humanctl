// Shared controls for hidden items include the eye, the Showing hidden row, actions for posts and
// projects, a lock message on direct links and the Hidden section on Taste. lib/hidden.ts handles
// visibility changes and navigation away.

import { useEffect, useRef, type ReactElement } from 'react';
import { SERVER_NAME } from '@humanctl/api/version';
import { HiddenBar } from '@humanctl/ui/blocks/hidden-bar';
import { HiddenList, type HiddenListEntry } from '@humanctl/ui/blocks/hidden-list';
import { HiddenLock } from '@humanctl/ui/blocks/hidden-lock';
import { HiddenLocked } from '@humanctl/ui/blocks/hidden-locked';
import { HiddenRows } from '@humanctl/ui/blocks/hidden-rows';
import { IconButton } from '@humanctl/ui/primitives/icon-button';

import type { MoreRow, MoreShared } from './more-menu';
import { track } from '../lib/analytics';
import { api, type BoardSummary, type HideBody, type PostView } from '../lib/api';
import { changingArchiveVisibility } from '../lib/archive';
import { boardRow } from '../lib/boards';
import { anyHidden, hiddenOn, hideHidden, setHiddenList, useHidden, type HideMatch } from '../lib/hidden';
import { addLockDevice, lockCan, lockWord, showThroughLock, toggleLock, useLock } from '../lib/lock';
import { machineLabel } from '../lib/posts';
import { go } from '../lib/route';
import { showToast } from '../lib/toast';
import { plural } from '../lib/time';
import { dropFeedCopy } from '../lib/feed-copy';

/** The app's read of the feed and the boards; a write reads again through it. Set once by the app. */
let refresh: () => Promise<void> = async () => undefined;
export function setHiddenRefresh(fn: () => Promise<void>): void { refresh = fn; }
/** Reads the feed and the boards again, after a write that changes what a list shows. */
export const reread = (): Promise<void> => refresh();

async function loadList(): Promise<void> {
  if (!hiddenOn()) return;
  const r = await api.hiddenList();
  if (r.ok && hiddenOn()) setHiddenList(r.data.list);
}

/** Show the eye beside the title when items are hidden, and on open posts while Hidden is on or the post is hidden. */
export function HiddenEye({ bar = false, openHidden = false }: { bar?: boolean; openHidden?: boolean }): ReactElement | null {
  const h = useHidden();
  const any = anyHidden(h);
  if (bar ? !(h.on || openHidden) : !any) return null;
  const needs = h.summary?.needsYou ?? 0;
  const label = h.on ? 'Hide again' : needs && !bar ? `Show hidden, ${needs} ${needs === 1 ? 'needs' : 'need'} you` : 'Show hidden';
  return (
    <IconButton
      variant="header"
      glyph={h.on ? 'eye' : 'eyeOff'}
      label={label}
      pressed={h.on}
      dot={!bar && !h.on && needs > 0}
      onClick={() => (h.on ? hideHidden('eye') : void showThroughLock('eye'))}
    />
  );
}

/** Tint the Hidden menu row when active and show a dot when hidden items need attention. */
export function useHiddenMore(): MoreShared {
  const h = useHidden();
  const needs = h.summary?.needsYou ?? 0;
  if (!anyHidden(h)) return { rows: [], dot: false, pressed: false };
  const row: MoreRow = h.on
    ? { id: 'hidden', label: 'Hide again', glyph: 'eye', onSelect: () => hideHidden('eye') }
    : { id: 'hidden', label: 'Show hidden', glyph: 'eyeOff', ...(needs ? { hint: `${needs} ${needs === 1 ? 'needs' : 'need'} you` } : {}), onSelect: () => void showThroughLock('eye') };
  return { rows: [row], dot: !h.on && needs > 0, pressed: h.on };
}

/** Show "Showing hidden" and the Hide action under the feed title while Hidden is on. */
export function HiddenShowing(): ReactElement | null {
  const h = useHidden();
  return h.on ? <HiddenBar onHide={() => hideHidden('row')} /> : null;
}

/** Explain a direct link to a hidden post or board while Hidden is off. */
export function HiddenLink({ what }: { what: 'post' | 'board' }): ReactElement {
  return <HiddenLocked title={`This ${what} is hidden`} onShow={() => void showThroughLock('link')} />;
}

// ---- Visibility changes for a post, project, rule or board ----

async function hideWrite(body: HideBody, done: string, undo: (() => void) | null, leaving?: () => void): Promise<boolean> {
  // Hidden while hidden things are off: the post leaves the screen now, the write follows.
  leaving?.();
  // Drop the feed cache before and after changing visibility. The next ordinary feed response
  // can repopulate it.
  dropFeedCopy();
  const finish = changingArchiveVisibility(body);
  const r = await api.hide(body).finally(finish);
  dropFeedCopy();
  if (!r.ok) {
    showToast(`Not saved: ${r.error}`, 3000);
    // A failed write can be the last of several. Only a read after it can restore visible posts.
    await refresh();
    return false;
  }
  // Allow more time to undo a source rule because it can hide many posts.
  showToast(done, body.scope === 'source' ? 9000 : 5000, undo ? { label: 'Undo', onPress: undo } : undefined);
  // Today's event names its scopes item, source and board.
  track('hidden_set', { scope: body.scope === 'board' ? 'deck' : body.scope, hidden: body.hidden });
  await refresh();
  await loadList();
  return true;
}

const itemBody = (p: { kind: PostView['kind']; host: string; workspace: string; id: string }, hidden: boolean): HideBody =>
  ({ scope: 'item', type: p.kind, host: p.host, workspace: p.workspace, id: p.id, hidden });

/** Hide or unhide one post. undo is left out when the call is itself an undo. */
export function hidePost(p: PostView, hidden: boolean, leaving?: () => void, isUndo = false): Promise<boolean> {
  return hideWrite(itemBody(p, hidden), hidden ? 'Post hidden' : 'Post no longer hidden', isUndo ? null : () => void hidePost(p, !hidden, undefined, true), hidden && !hiddenOn() ? leaving : undefined);
}

/** Hide everything from a project, or stop: a rule on its repo, which also matches the project the page shows. */
export function hideProject(project: string, hidden: boolean, leaving?: () => void, isUndo = false): Promise<boolean> {
  return hideWrite({ scope: 'source', match: { repo: project }, hidden }, hidden ? `Hiding everything from ${project}` : `No longer hiding ${project}`,
    isUndo ? null : () => void hideProject(project, !hidden, undefined, true), hidden && !hiddenOn() ? leaving : undefined);
}

/** The rule that hides everything from this project and nothing narrower, while hidden things show (hidRuleFor). */
export const projectRule = (rules: HideMatch[], project: string | null): HideMatch | undefined =>
  project ? rules.find((r) => r.repo === project && !r.harness && !r.host) : undefined;

/** Show actions for hiding a post or its project and a link to hidden items. */
export function HiddenPostRows({ post, onLeave }: { post: PostView; onLeave: () => void }): ReactElement {
  const h = useHidden();
  const project = post.origin.project;
  const ruled = Boolean(h.on && projectRule(h.summary?.rules ?? [], project));
  return (
    <HiddenRows
      hidden={Boolean(post.hidden)}
      {...(project ? { project, projectHidden: ruled, onProject: () => void hideProject(project, !ruled, onLeave) } : {})}
      onItem={() => void hidePost(post, !post.hidden, onLeave)}
    />
  );
}

// ---- Hidden section on Taste ----

const HARNESS: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', openclaw: 'OpenClaw' };

/** Describe the rule in words, for example "Everything from Codex in orchard on mbp". */
export function ruleWords(m: HideMatch): string {
  const from = [m.harness ? HARNESS[m.harness] ?? m.harness : '', m.repo ? `${m.harness ? 'in ' : ''}${m.repo}` : ''].filter(Boolean).join(' ');
  const on = m.host ? machineLabel(m.host) : '';
  return `Everything from ${from ? `${from}${on ? ` on ${on}` : ''}` : on}`;
}
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** Keep the Hidden section in view as Taste loads above it, for up to two seconds or until user input. */
function useSeek(want: boolean, ready: boolean): void {
  const done = useRef(false);
  useEffect(() => {
    if (!want || !ready || done.current) return undefined;
    done.current = true;
    const show = (): void => document.querySelector('[data-slot="hidden-list"]')?.scrollIntoView({ block: 'center' });
    show();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(show) : null;
    if (ro && document.body) ro.observe(document.body);
    const kinds = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const end = (): void => {
      window.clearTimeout(timer);
      ro?.disconnect();
      for (const k of kinds) window.removeEventListener(k, end, true);
    };
    const timer = window.setTimeout(end, 2000);
    for (const k of kinds) window.addEventListener(k, end, { capture: true, passive: true });
    return end;
  }, [want, ready]);
}

/** Passkey controls below the Hidden panel. */
function LockGroup(): ReactElement {
  const lock = useLock();
  const can = lockCan() && lock.can;
  const made = lock.devices.length ? `Set up on ${lock.devices.join(', ')}. ` : '';
  const note = !lock.known ? undefined
    : lock.on ? { before: `${made}If the passkey is lost, run `, command: `${SERVER_NAME} lock off`, after: ' on the machine that runs humanctl.' }
      : can ? { before: 'Each time hidden things are shown in a browser, the device checks it is you. It does not cover agents, which read humanctl from the command line.' }
        : { before: 'This address can not ask for a passkey. Open humanctl by its https name to set the lock up.' };
  return (
    <HiddenLock
      word={lockWord()}
      on={lock.on}
      disabled={!(lock.known && (can || lock.on))}
      canAdd={lock.on && can}
      {...(note ? { note } : {})}
      onToggle={() => void toggleLock()}
      onAdd={() => void addLockDevice()}
    />
  );
}

export function HiddenTaste({ boards }: { boards: BoardSummary[] }): ReactElement | null {
  const h = useHidden();
  const lock = useLock();
  useSeek(h.want, h.summary !== null);
  useEffect(() => {
    if (h.on) void loadList();
  }, [h.on]);
  // The row is there whenever anything is hidden, while the lock is on, and when asked for: the lock is under it.
  if (!anyHidden(h) && !h.want && !lock.on) return null;
  const L = h.list ?? { sources: [], items: [], boards: [] };
  const now = new Date();
  const sources: HiddenListEntry[] = L.sources.map((s) => ({
    key: s.key,
    title: ruleWords(s.match),
    detail: [s.posts || !s.boards ? plural(s.posts, 'post') : '', s.boards ? plural(s.boards, 'board') : ''].filter(Boolean).join(' · '),
  }));
  const ones: HiddenListEntry[] = [
    ...L.items.map((it) => ({ key: `${it.type}:${it.host}/${it.workspace}/${it.id}`, title: it.title, detail: [it.type === 'ask' ? 'Ask' : 'Post', it.project].filter(Boolean).join(' · ') })),
    ...L.boards.map((b) => ({ key: `board:${b.boardId}`, title: b.title, detail: 'Board' })),
  ];
  const unhide = (group: 'source' | 'one', key: string): void => {
    if (group === 'source') {
      const s = L.sources.find((x) => x.key === key);
      if (!s) return;
      const words = lower(ruleWords(s.match));
      const set = (hidden: boolean, isUndo: boolean): void => void hideWrite({ scope: 'source', match: s.match, hidden }, hidden ? `Hiding ${words}` : `No longer hiding ${words}`, isUndo ? null : () => set(!hidden, true));
      set(false, false);
      return;
    }
    if (key.startsWith('board:')) {
      const id = key.slice('board:'.length);
      const set = (hidden: boolean, isUndo: boolean): void => void hideWrite({ scope: 'board', boardId: id, hidden }, hidden ? 'Board hidden' : 'Board no longer hidden', isUndo ? null : () => set(!hidden, true));
      set(false, false);
      return;
    }
    const it = L.items.find((x) => `${x.type}:${x.host}/${x.workspace}/${x.id}` === key);
    if (!it) return;
    const set = (hidden: boolean, isUndo: boolean): void => void hideWrite(itemBody({ kind: it.type, host: it.host, workspace: it.workspace, id: it.id }, hidden), hidden ? 'Post hidden' : 'Post no longer hidden', isUndo ? null : () => set(!hidden, true));
    set(false, false);
  };
  return (
    <HiddenList
      open={h.on}
      boards={h.on ? boards.filter((b) => b.hidden).map((b) => boardRow(b, now)) : []}
      onToggle={() => (h.on ? hideHidden('taste') : void showThroughLock('taste'))}
      onOpenBoard={(id) => {
        track('board_opened', { from: 'taste' });
        go({ screen: 'board', boardId: id });
      }}
      sources={sources}
      ones={ones}
      onUnhide={unhide}
    >
      <LockGroup />
    </HiddenList>
  );
}

/** Turn Hidden off from the eye on an individual row. */
export const hideAgain = (): void => hideHidden('post');
