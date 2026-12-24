// Guard: exactly one file in the repository defines StudioStart, and it is
// packages/studio-start/src/studio.ts. A second copy (for example the old
// packages/vscode-java/src/studio.ts) makes the count 2 and this test fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// This file sits in packages/studio-start/test; the repository root is three levels up.
const root = join(here, '..', '..', '..');
const SKIP = new Set(['node_modules', 'dist', 'out']);
const DEFINES = /^export class StudioStart\b/m;

function walk(dir, found) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path, found);
    } else if (name.endsWith('.ts') && DEFINES.test(readFileSync(path, 'utf8'))) {
      found.push(path);
    }
  }
}

test('exactly one file defines StudioStart, and it is packages/studio-start/src/studio.ts', () => {
  const found = [];
  const packages = join(root, 'packages');
  for (const pkg of readdirSync(packages)) {
    const src = join(packages, pkg, 'src');
    if (existsSync(src) && statSync(src).isDirectory()) walk(src, found);
  }
  const defining = found.map((p) => relative(root, p).split('\\').join('/')).sort();
  assert.deepEqual(
    defining,
    ['packages/studio-start/src/studio.ts'],
    `StudioStart is defined in ${defining.length} files: ${defining.join(', ')}`,
  );
});
