// The Feed and Boards menus use a single PostMenu for header actions except Filter, following Linear's
// mobile app. Rows with submenus open choices under a Back row. The app supplies Hidden and Settings.

import { useState, type ReactElement } from 'react';
import { PostMenu, type MenuRow } from '@humanctl/ui/blocks/post-menu';
import { IconButton } from '@humanctl/ui/primitives/icon-button';

export interface MoreRow extends Omit<MenuRow, 'opens' | 'onSelect'> {
  /** A list of choices this row opens; each choice closes the menu. */
  sub?: MenuRow[];
  onSelect?: () => void;
}

/** What the app hands each screen for its menu: the rows every screen shares, and the button's dot and tint. */
export interface MoreShared { rows: MoreRow[]; dot: boolean; pressed: boolean }

export interface MoreMenuProps {
  /** Rows in groups, a gap between groups. Empty groups are left out. */
  groups: MoreRow[][];
  /** A dot indicates hidden items that need attention. */
  dot?: boolean;
  /** The button is tinted: hidden things show. */
  pressed?: boolean;
}

export function MoreMenu({ groups, dot, pressed }: MoreMenuProps): ReactElement {
  const [menu, setMenu] = useState<{ anchor: HTMLElement; sub: string | null; byKey: boolean } | null>(null);
  const close = (): void => setMenu(null);
  const open = menu?.sub ? groups.flat().find((r) => r.id === menu.sub) : undefined;
  const rows: MenuRow[][] = !menu ? [] : open?.sub
    ? [open.sub.map((r) => ({ ...r, onSelect: () => { close(); r.onSelect(); } }))]
    : groups.filter((g) => g.length).map((g) => g.map((r): MenuRow => {
      const { sub, onSelect, ...rest } = r;
      return sub
        ? { ...rest, opens: true, onSelect: () => setMenu({ ...menu, sub: r.id }) }
        : { ...rest, onSelect: () => { close(); onSelect?.(); } };
    }));
  return (
    <>
      <IconButton variant="header" glyph="more" label="More" menu dot={Boolean(dot)} {...(pressed ? { pressed: true } : {})} onClick={(el) => setMenu({ anchor: el, sub: null, byKey: false })} />
      {/* Mounted only while open: the post menu is the one [data-slot="post-menu"] the rest of the page looks for. */}
      {menu ? (
        <PostMenu
          open
          anchor={menu.anchor}
          groups={rows}
          {...(open ? { back: { label: open.label, onBack: () => setMenu({ ...menu, sub: null }) } } : {})}
          byKey={menu.byKey}
          onClose={close}
          label="More"
        />
      ) : null}
    </>
  );
}
