// Writes packages/api/openapi.json from the route definitions.
//   npm run openapi -w @humanctl/api

import fs from 'node:fs';
import path from 'node:path';

import { openApiDocument } from '../src/openapi.ts';

const out = path.join(import.meta.dirname, '..', 'openapi.json');
fs.writeFileSync(out, `${JSON.stringify(openApiDocument(), null, 2)}\n`);
console.log(`wrote ${out}`);
