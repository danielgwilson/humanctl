'use strict';

// Single source of truth for content that must never appear in this public
// repository: personal machine topology, owner-identifying residue, and
// credential shapes. Consumed by scripts/package-hygiene-check.js (repo scan
// plus packed-tarball scan), scripts/leak-scan.mjs (commit-time and CI scan),
// and their selftests.
//
// Every literal is split across string concatenations so this file never
// matches its own patterns. Extend the list the same way; a joined literal
// here would flag every scan that reads this file.

const { hash } = process.getBuiltinModule('node:crypto');

// Preserve the previous release's exclusions without listing personal
// associations in source, test fixtures or CI output. These fingerprints
// only identify previously public terms. Never add secrets here.
const RESERVED = new Set([
  '+pisBKvl0BWYt299fYI4EogRz2L+b646YkZ2F0aGtbM=',
  '/IbanpBM48ae4vYpFiOp9d6mPyoXBBT54ntGLQzhuJg=',
  '47R4gadYC5ELz9QrUsPHzim8SsJhV25FhHNqdkVH8eE=',
  'W3+DLdlX9rMmhqq/5Rg1tANrFF9xsa7yOJVTRKm4Z8s=',
  'Y0yZRZLhguNmaBW2DnzsDuzjx1j0AmFG0O1nYsSmq8A=',
  'ezmMMQhpxLiIkTmccL1RC4j5nkfBfuWBRxEKsCW5Lds=',
  'jba2inb7lX+30FmPhRIb/NBeL9W4XaX2WGuW1gD9KmY=',
  'kXl5R2MeeV8YkAfiwrPeZyzYAhZ7aEa8lK+oDlXHUWw=',
  'mXU3r6RBy4QIOrs7ZGQW2DRTjHC0GoqZx0pcdB2kvrM=',
  'p9DFd8z2CXaaKPDAj+hZpkEiy89AWBo5wiS8WSVtr6w=',
  'x8DvT3cNkpyToFyX5+MMatOEAcFAa0P0N5uVNUYdY4Q=',
  'yYetw4y1U2VU9wpdDbaQClnU1KMuhLpI91szAak5xq4=',
]);

// Match whole words and the previous compound forms, even in a path or
// longer hostname. Compare a normalized spelling, including repeated spaces.
function reservedIdentifier(text, fingerprints = RESERVED) {
  if (text.length < 5) return false;
  const normalized = text.toLowerCase().replace(/\s+/g, ' ');
  const shapes = [
    /\b([a-z]{5,10})\b/g,
    /(?=([a-z]{6}(?:-[a-z]{4})?-[a-z]{8}))/g,
    /(?=([a-z]{6}[. ][a-z]{6}))/g,
    /(?=([a-z]{13}\.[a-z]{3}))/g,
  ];
  for (const shape of shapes) {
    for (const [, part] of normalized.matchAll(shape)) {
      if (fingerprints.has(hash('sha256', part, 'base64'))) return true;
    }
  }
  return false;
}

const DENIED_TEXT_PATTERNS = [
  {
    label: 'agent token',
    regex: new RegExp('hc' + 't_[a-f0-9]{48}', 'gi'),
  },
  {
    label: 'private one-time link',
    regex: new RegExp('/op' + 'en#[a-f0-9]{64}', 'gi'),
  },
  {
    label: 'private network hostname',
    regex: new RegExp('[A-Za-z0-9.-]+\\.t' + 's\\.net\\b', 'gi'),
  },
  {
    label: 'personal tunnel hostname',
    regex: new RegExp('[a-z0-9-]+\\.ngr' + 'ok(?:-free)?\\.(?:app|dev|io)\\b', 'gi'),
  },
  {
    label: 'analytics project token',
    regex: new RegExp('ph' + 'c_[a-zA-Z0-9]{24,}', 'g'),
  },
  {
    // No trailing anchor: "/Us" + "ers/name readme" mid-sentence must still
    // match, not only path-shaped occurrences ending in a slash.
    label: 'macOS absolute home path',
    regex: new RegExp('/' + 'Users/[A-Za-z0-9._-]+', 'g'),
  },
  {
    label: 'Windows absolute home path',
    regex: new RegExp('[A-Za-z]:\\\\' + 'Users\\\\[^\\\\\\s]+', 'g'),
  },
  {
    label: 'Linux absolute home path',
    // /home/dev is the repository's explicit synthetic fixture identity.
    regex: new RegExp('/' + 'home/(?!dev\\b)[A-Za-z0-9._-]+', 'g'),
  },
  {
    label: 'repository-local home shortcut',
    regex: new RegExp('~/(?:' + 'local_git|codex)\\b', 'g'),
  },
  { label: 'reserved identifier', matches: reservedIdentifier },
  {
    label: 'private key marker',
    regex: new RegExp('BEGIN [A-Z ]*' + 'PRIVATE KEY', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'AWS access key shape',
    regex: new RegExp('AK' + 'IA[0-9A-Z]{16}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'GitHub token shape',
    regex: new RegExp('gh' + '[pousr]_[A-Za-z0-9]{36,}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'Slack token shape',
    regex: new RegExp('xox' + '[baprs]-[A-Za-z0-9-]{10,}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'Anthropic key shape',
    regex: new RegExp('sk-' + 'ant-[A-Za-z0-9_-]{20,}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'API key shape',
    regex: new RegExp('sk-' + '[A-Za-z0-9]{32,}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'npm token shape',
    regex: new RegExp('npm_' + '[A-Za-z0-9]{36,}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    // Stripe live secret and restricted keys use an underscore, so the generic
    // sk-[A-Za-z0-9]{32,} pattern above (a hyphen) never catches them.
    label: 'Stripe live key shape',
    regex: new RegExp('(?:sk|rk)_' + 'live_[A-Za-z0-9]{16,}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
  {
    label: 'Google API key shape',
    regex: new RegExp('AIza' + '[0-9A-Za-z_-]{35}', 'g'),
    exclude: 'scripts/secret-scan.sh',
  },
];

function matchesPattern(pattern, text) {
  if (pattern.matches) return pattern.matches(text);
  pattern.regex.lastIndex = 0;
  return pattern.regex.test(text);
}

module.exports = { DENIED_TEXT_PATTERNS, matchesPattern, reservedIdentifier };
