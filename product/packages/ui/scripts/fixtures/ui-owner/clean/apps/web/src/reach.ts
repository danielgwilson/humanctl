// A baselined site, and selectors that are not registry markup.
export const rowOf = (): Element | null => document.querySelector('[data-slot="post-card"]');
export const meta = (): Element | null => document.querySelector('meta[name="theme-color"]');
