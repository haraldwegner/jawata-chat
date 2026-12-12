// The chat's release workflow checks against the engine version PINNED in build/engine.pin (28i R1.1 D4), never the engine's newest release.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('build/engine.pin holds one line of X.Y.Z digits with no leading v and ends with a single newline', () => {
  const text = read('build/engine.pin');
  assert.match(text, /^\d+\.\d+\.\d+\n$/);
});

test('the release workflow does not resolve the engine from the newest release', () => {
  assert.equal(read('.github/workflows/release.yml').includes('jawata-mcp/releases/latest'), false);
});

test('the release workflow resolves the engine from the tag of the pinned version', () => {
  assert.equal(read('.github/workflows/release.yml').includes('jawata-mcp/releases/tags/v'), true);
});

test('the release workflow reads the pin from build/engine.pin', () => {
  assert.equal(read('.github/workflows/release.yml').includes('build/engine.pin'), true);
});
