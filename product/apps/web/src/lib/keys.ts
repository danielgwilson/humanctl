// Settings and the keyboard shortcuts sheet (?) share this list of page and board shortcuts.

import type { KeyGroup } from '@humanctl/ui/blocks/key-list';

/** Use ⌘ on a Mac, iPhone or iPad and Ctrl elsewhere. */
export const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘' : 'Ctrl';

export const KEY_COLUMNS: KeyGroup[][] = [
  [
    {
      title: 'Feed',
      rows: [
        { what: 'Next, previous post', keys: ['J', 'K'] },
        { what: 'Open the post', keys: ['Enter'] },
        { what: 'Close, or clear a filter', keys: ['Esc'] },
        { what: 'Answer an ask', keys: ['1 to 9'] },
        { what: 'Mark read or unread', keys: ['S', 'U'] },
        { what: 'React', keys: ['R'] },
        { what: 'Save', keys: ['B'] },
        { what: 'Pin', keys: ['P'] },
        { what: 'Snooze, unsnooze', keys: ['Z'] },
        { what: 'Archive, unarchive', keys: ['E'] },
        { what: 'Copy as markdown', keys: ['C'] },
      ],
    },
  ],
  [
    {
      title: 'Anywhere',
      rows: [
        { what: 'Search the feed', keys: ['/'] },
        { what: 'Jump to anything', keys: [MOD, 'K'] },
        { what: 'Settings', keys: [MOD, ','] },
        { what: 'This list', keys: ['?'] },
      ],
    },
    {
      title: 'On a board',
      rows: [
        { what: 'Vote on an unanswered card', keys: ['←', '↑', '→'] },
        { what: 'Browse an answered card', keys: ['←', '→'] },
        { what: 'The fourth answer, on a board with four', keys: ['↓'] },
        { what: 'Skip', keys: ['S'] },
        { what: 'Undo the last step', keys: ['Z'] },
        { what: 'Card details', keys: ['Space'] },
        { what: 'Write a comment', keys: ['N'] },
      ],
    },
  ],
];
