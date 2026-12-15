// blob-refs.ts names every place a blob's sha256 is kept, so the sweep of abandoned board uploads deletes only bytes
// nothing names. This fails when the code gains a writer of the blob store that the list does not name.

import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { BLOB_WRITERS } from '../src/index.ts';

describe('blob writers', () => {
  it('are the ones blobInUse knows', () => {
    const app = path.join(import.meta.dirname, '..', '..', '..');
    const files = fs.globSync('{apps,packages}/*/src/**/*.{ts,tsx}', { cwd: app })
      .filter((f) => f !== 'packages/db/src/blobs.ts' && /\.(putBytes|putFile)\(/.test(fs.readFileSync(path.join(app, f), 'utf8')));
    expect(files.sort()).toEqual([...BLOB_WRITERS].sort());
  });
});
