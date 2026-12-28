// The window proof must not read the stand-in door's marker from the unexpanded
// first text of the Dashboard: the new page shows the door's answer as a
// workspace row, and the project name `standin-door-marker` sits in a folded row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  new URL('../src/test-visual/screens-reach.test.ts', import.meta.url),
  'utf8',
);

test('the proof does not read standin-door-marker from the unexpanded first text', () => {
  assert.ok(
    !/firstText\.includes\(\s*'standin-door-marker'\s*\)/.test(src),
    "screens-reach.test.ts still reads 'standin-door-marker' from firstText (the unexpanded Dashboard text)",
  );
});
