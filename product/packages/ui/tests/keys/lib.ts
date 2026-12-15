// What a keyboard test can do: tab into a catalog state's frame, read what has focus (its role, its accessible
// name and whether its focus shows), press keys and read attributes. Each tests/keys/<item>.keys.ts default-
// exports a KeyTest; tests/run-keys.ts runs them all against the built catalog.

import type { Page } from 'playwright-core';

export interface Focused {
  tag: string;
  role: string | null;
  name: string;
  tabIndex: number;
  /** The focus can be seen: an outline or a box shadow. */
  visible: boolean;
  inFrame: boolean;
  attrs: Record<string, string | null>;
  value: string | null;
}

export interface KeyContext {
  page: Page;
  /** Tab until focus is inside the state's frame. */
  tabInto: (max?: number) => Promise<Focused>;
  tab: () => Promise<Focused>;
  press: (key: string) => Promise<Focused>;
  type: (text: string) => Promise<Focused>;
  focused: () => Promise<Focused>;
  expect: (ok: boolean, message: string) => void;
  /** A real control with a name matching `name`, and a focus ring that shows. */
  expectControl: (f: Focused, name: RegExp) => void;
}

export interface KeyTest {
  item: string;
  state: string;
  run: (t: KeyContext) => Promise<void>;
}

const CONTROL_TAGS = new Set(['button', 'a', 'textarea', 'input', 'select', 'summary']);
const CONTROL_ROLES = new Set(['button', 'link', 'tab', 'checkbox', 'switch', 'radio', 'group', 'menuitem', 'textbox']);

export async function focusedOf(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const blank = { tag: '', role: null, name: '', tabIndex: -1, visible: false, inFrame: false, attrs: {}, value: null };
    if (!el || el === document.body) return blank;
    const cs = getComputedStyle(el);
    const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
    const shadow = cs.boxShadow !== 'none' && cs.boxShadow !== '';
    const labelled = el.getAttribute('aria-labelledby');
    const byId = labelled ? labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
    const placeholder = el.getAttribute('placeholder') ?? '';
    const name = (el.getAttribute('aria-label') ?? (byId || (el.textContent ?? '').trim() || placeholder)).replace(/\s+/g, ' ').trim();
    const attrs: Record<string, string | null> = {};
    for (const a of ['aria-pressed', 'aria-current', 'aria-expanded', 'aria-keyshortcuts', 'aria-haspopup', 'disabled', 'data-pressed']) attrs[a] = el.getAttribute(a);
    const value = 'value' in el ? String((el as HTMLTextAreaElement).value) : null;
    return { tag: el.tagName.toLowerCase(), role: el.getAttribute('role'), name, tabIndex: el.tabIndex, visible: outline || shadow, inFrame: Boolean(el.closest('[data-shot]')), attrs, value };
  });
}

export function context(page: Page): KeyContext {
  const t: KeyContext = {
    page,
    focused: () => focusedOf(page),
    tab: async () => {
      await page.keyboard.press('Tab');
      return focusedOf(page);
    },
    press: async (key) => {
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
      return focusedOf(page);
    },
    type: async (text) => {
      await page.keyboard.type(text);
      return focusedOf(page);
    },
    tabInto: async (max = 20) => {
      for (let i = 0; i < max; i += 1) {
        const f = await t.tab();
        if (f.inFrame) return f;
      }
      throw new Error(`no focusable element in the frame after ${max} tabs`);
    },
    expect: (ok, message) => {
      if (!ok) throw new Error(message);
    },
    expectControl: (f, name) => {
      const control = CONTROL_TAGS.has(f.tag) || (f.role !== null && CONTROL_ROLES.has(f.role)) || f.tabIndex >= 0;
      t.expect(control, `focus is on a <${f.tag}> that is not a control`);
      t.expect(f.name.length > 0, `the focused <${f.tag}> has no accessible name`);
      t.expect(name.test(f.name), `focused "${f.name}", expected ${String(name)}`);
      t.expect(f.visible, `the focus on "${f.name}" does not show: no outline and no box shadow`);
    },
  };
  return t;
}
