// The post menu and Tapback picker share the active post in lib/actions.ts. Group Archive or Unarchive
// with Not interested. Snooze replaces the menu rows with time choices and a picker that repeats
// the selected time in its final row.

import { useState, type ReactElement } from 'react';
import { PostMenu, type MenuRow } from '@humanctl/ui/blocks/post-menu';
import { Tapback } from '@humanctl/ui/blocks/tapback';

import { closePanel, copyPost, openMenu, react, setMark, snoozeChoices, snoozing, untilLabel, usePanel } from '../lib/actions';
import { archivePost, archivedNow, notInterested, readNow, setRead } from '../lib/archive';
import type { PostView } from '../lib/api';
import { feedPostOf } from '../lib/posts';
import { growClose } from '../lib/grow';
import { back as goBack } from '../lib/route';
import { hidePost } from './hidden';

export interface ActionsLayerProps {
  posts: PostView[] | null;
  onUpdate: (p: PostView) => void;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const local = (x: Date): string => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
const tomorrowNine = (): string => { const d = new Date(Date.now() + 86_400_000); return local(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0)); };

export function ActionsLayer({ posts, onUpdate }: ActionsLayerProps): ReactElement {
  const panel = usePanel();
  const p = panel ? (posts ?? []).find((x) => x.key === panel.key) : undefined;
  const [pick, setPick] = useState(tomorrowNine);
  const menuOpen = Boolean(panel && p && panel.kind === 'menu');
  const byKey = Boolean(panel?.byKey);
  const done = (fn: () => void) => (): void => {
    closePanel();
    fn();
  };

  let groups: MenuRow[][] = [];
  let back: { label: string; onBack: () => void } | undefined;
  let picker: Parameters<typeof PostMenu>[0]['picker'];
  if (p && panel?.view === 'snooze') {
    back = { label: 'Snooze', onBack: () => panel && openMenu(p, panel.anchor, panel.byKey, 'main') };
    groups = [snoozeChoices().map((c) => ({ id: c.label, label: c.label, hint: c.hint, onSelect: done(() => void setMark(p, 'snoozed', true, onUpdate, { until: c.until, byKey })) }))];
    const t = Date.parse(pick);
    const ok = Number.isFinite(t) && t > Date.now();
    picker = {
      value: pick, min: local(new Date()), label: 'Another time', onChange: setPick,
      setLabel: ok ? `Snooze until ${untilLabel(t)}` : 'Pick a time ahead of now', disabled: !ok,
      onSet: done(() => void setMark(p, 'snoozed', true, onUpdate, { until: new Date(t).toISOString(), byKey })),
    };
  } else if (p) {
    const fromOpenPost = Boolean(panel?.anchor?.closest('[data-slot="push-screen"]'));
    const fp = feedPostOf(p, new Date(), 'open');
    const words = fp.blocks[0]?.type === 'text' ? fp.blocks[0].text : '';
    const first: MenuRow[] = [
      { id: 'save', label: p.savedAt ? 'Remove from Saved' : 'Save', glyph: p.savedAt ? 'bookmarkOn' : 'bookmark', onSelect: done(() => void setMark(p, 'saved', !p.savedAt, onUpdate, { byKey })) },
      { id: 'pin', label: p.pinnedAt ? 'Unpin' : 'Pin to the top', glyph: p.pinnedAt ? 'pinOn' : 'pin', onSelect: done(() => void setMark(p, 'pinned', !p.pinnedAt, onUpdate, { byKey })) },
      snoozing(p)
        ? { id: 'unsnooze', label: 'Unsnooze', glyph: 'clockOff', onSelect: done(() => void setMark(p, 'snoozed', false, onUpdate, { byKey })) }
        : { id: 'snooze', label: 'Snooze', glyph: 'clock', opens: true, onSelect: () => panel && openMenu(p, panel.anchor, panel.byKey, 'snooze') },
    ];
    // Every post can be marked read or unread. An explicit Read also acknowledges eligible posts (lib/archive.ts).
    const read = readNow(p);
    first.push({ id: 'read', label: read ? 'Mark as unread' : 'Mark as read', glyph: read ? 'bubbleDot' : 'bubble', onSelect: done(() => void setRead(p, !read, 'toggle', onUpdate, 'menu')) });
    // Archive and Not interested take the post off the feed; from the open post, it closes as Hide's does.
    const leave = (): void => { if (fromOpenPost) growClose(document.querySelector<HTMLElement>('[data-slot="push-screen"][aria-hidden="false"]'), p.key, () => goBack({ screen: 'feed' })); };
    const off: MenuRow[] = [
      archivedNow(p)
        ? { id: 'unarchive', label: 'Unarchive', glyph: 'archive', onSelect: done(() => void archivePost(p, false, onUpdate, { via: 'menu', byKey })) }
        : { id: 'archive', label: 'Archive', glyph: 'archive', onSelect: done(() => { void archivePost(p, true, onUpdate, { via: 'menu', byKey }); leave(); }) },
    ];
    if (!p.notInterestedAt) off.push({ id: 'not-interested', label: 'Not interested', glyph: 'close', onSelect: done(() => { void notInterested(p, true, onUpdate, { via: 'menu', byKey }); leave(); }) });
    groups = [
      first,
      off,
      [
        { id: 'copy', label: 'Copy as markdown', glyph: 'copy', onSelect: done(() => void copyPost(p, 'md', fp.title, words)) },
        { id: 'copy-id', label: 'Copy post id', glyph: 'hash', onSelect: done(() => void copyPost(p, 'id', fp.title, words)) },
      ],
      // Separate Hide or Unhide from the other actions. With Hidden off, hiding an open post closes it
      // immediately via growClose, just like the controls below the post.
      [
        {
          id: 'hide',
          label: p.hidden ? 'Unhide post' : 'Hide post',
          glyph: 'eyeOff',
          onSelect: done(() => void hidePost(p, !p.hidden, fromOpenPost ? () => growClose(document.querySelector<HTMLElement>('[data-slot="push-screen"][aria-hidden="false"]'), p.key, () => goBack({ screen: 'feed' })) : undefined)),
        },
      ],
    ];
  }

  return (
    <>
      <PostMenu open={menuOpen} anchor={menuOpen ? panel?.anchor ?? null : null} groups={groups} {...(back ? { back } : {})} {...(picker ? { picker } : {})} byKey={byKey} onClose={closePanel} />
      <Tapback
        open={Boolean(panel && p && panel.kind === 'tapback')}
        anchor={panel?.kind === 'tapback' ? panel.anchor : null}
        mine={(p?.reactions ?? []).filter((r) => r.mine).map((r) => r.emoji)}
        onPick={(emoji) => {
          closePanel();
          if (p) void react(p, emoji, onUpdate);
        }}
        onClose={closePanel}
      />
    </>
  );
}
