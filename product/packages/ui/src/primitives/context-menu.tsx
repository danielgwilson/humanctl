// A context menu on Base UI's ContextMenu (shadcn base-nova `context-menu`, shadcn 4.13.0), drawn as the post menu's
// glass (blocks/post-menu.css). Right click, long press on touch, Shift+F10 and the Menu key open it on the target;
// Escape closes it. It wraps its children in a box that takes no space of its own.
//
// What keeps the browser's own menu (Copy and Paste matter there): a text field, a link, and a click inside selected
// text. Everywhere else the browser's menu is replaced: by this menu inside a ContextMenu, by nothing outside one
// (installNativeMenuGuard, called once by the app and by every ContextMenu).
import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type TouchEvent } from 'react';

export interface ContextMenuItem {
  /** Stable name, for keys and tests. */
  id: string;
  label: string;
  /** The shortcut that runs the same action, as the key sheet names it: "U", "E". */
  hint?: string;
  /** Runs the action; the same function the button or key runs. */
  onSelect: () => void;
}

export interface ContextMenuProps {
  /** The items for this target. An empty list opens no menu (the target keeps its place in the tree, so a card is not remounted when its items come and go). */
  items: ContextMenuItem[];
  children: ReactNode;
  /** false: a long press does not open the menu (a board card, whose swipe the press would fight). Right click and the keys still do. */
  touch?: boolean;
  /** The accessible name of the menu. */
  label?: string;
  /** Close on a change of target without remounting the child, e.g. a card in motion. */
  targetKey?: string;
  /** Called with the open state, for tests and for a screen that pauses something while it shows. */
  onOpenChange?: (open: boolean) => void;
}

/** True where the browser's own menu stays: a field, a link, or a click inside selected text. */
export function keepsNativeMenu(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, a[href], [contenteditable]:not([contenteditable="false"]), [data-native-menu]')) return true;
  const sel = typeof window !== 'undefined' ? window.getSelection() : null;
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim() && sel.containsNode(target, true));
}

let guarded = false;
/**
 * One capture listener on the window. Where the native menu stays, it stops the event before Base UI's own listeners
 * (which would cancel it); anywhere else it cancels the native menu, so app chrome never shows the browser's.
 */
export function installNativeMenuGuard(): void {
  if (guarded || typeof window === 'undefined') return;
  guarded = true;
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (keepsNativeMenu(e.target)) {
        e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
    },
    true,
  );
}

/** True when a touch caused the event: Base UI's own long press (touchstart) or Android's contextmenu on a long press. */
const fromTouch = (e: Event | undefined): boolean => Boolean(e && (e.type.startsWith('touch') || (e as PointerEvent).pointerType === 'touch'));

/**
 * Base UI's trigger calls stopPropagation on touchstart, and React passes that to the native event, which then never
 * reaches the window: the feed's pull to refresh listens there. The trigger's call is made a no-op for this event.
 */
const keepTouchFlowing = (e: TouchEvent): void => {
  e.stopPropagation = () => undefined;
};

export function ContextMenu({ items, children, touch = true, label = 'Actions', targetKey, onOpenChange }: ContextMenuProps): ReactElement {
  const actions = useRef<ContextMenuPrimitive.Root.Actions>(null);
  const [menu, setMenu] = useState<{ open: boolean; targetKey: string | undefined } | null>(null);
  const invalid = menu && (menu.targetKey !== targetKey || items.length === 0);
  useLayoutEffect(() => {
    // Finish the close before another card inherits the popup, even if a menu action
    // already started the fade. Keep the trigger and its child mounted throughout.
    if (!invalid || !menu) return;
    actions.current?.unmount();
    setMenu(null);
    if (menu.open) onOpenChange?.(false);
  }, [menu, invalid, onOpenChange]);
  useEffect(installNativeMenuGuard, []);
  return (
    <ContextMenuPrimitive.Root
      actionsRef={actions}
      open={Boolean(menu?.open && !invalid)}
      disabled={items.length === 0}
      onOpenChange={(next, details) => {
        if (next && fromTouch(details.event)) {
          // A detached target gets its own touchend, so the trigger cannot cancel the pending long press.
          const target = details.event.target;
          if (!touch || (target instanceof Node && !target.isConnected)) return;
          // A chart takes its own hold inside a post. Right click and the keys still open the menu.
          if (target instanceof Element && target.closest('[data-no-touch-menu]')) return;
        }
        setMenu({ open: next, targetKey });
        onOpenChange?.(next);
      }}
    >
      <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" className="ctx-trigger" onTouchStartCapture={keepTouchFlowing}>
        {children}
      </ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Positioner className="ctx-positioner" sideOffset={4} collisionPadding={8}>
          <ContextMenuPrimitive.Popup data-slot="context-menu" aria-label={label} className="ctx-menu">
            {items.map((item) => (
              <ContextMenuPrimitive.Item key={item.id} data-id={item.id} className="ctx-menu-row" onClick={() => item.onSelect()}>
                <span>{item.label}</span>
                {item.hint ? <span className="ctx-menu-hint" aria-hidden="true">{item.hint}</span> : null}
              </ContextMenuPrimitive.Item>
            ))}
          </ContextMenuPrimitive.Popup>
        </ContextMenuPrimitive.Positioner>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  );
}
