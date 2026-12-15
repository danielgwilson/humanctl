// A screen that selects registry markup by slot and by class.
export const rowOf = (): Element | null => document.querySelector('[data-slot="post-card"]');
export const rowsOf = (): NodeListOf<Element> => document.querySelectorAll('.fixture-row');
