// The Claude adapter is pinned in ONE place: claude-adapter.json. Both the live test and the recorder read it,
// and no other source file names the adapter's version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pinFile = join(root, 'claude-adapter.json');
const readers = [
  join(root, 'packages', 'vscode', 'src', 'test-live', 'live-agent.test.ts'),
  join(root, 'scripts', 'record-claude.mjs'),
];
const secondPin = /claude-agent-acp@\d/;

test('claude-adapter.json names the adapter package and its version', () => {
  const pin = JSON.parse(readFileSync(pinFile, 'utf8'));
  assert.equal(typeof pin.package, 'string', 'the package is a string');
  assert.notEqual(pin.package, '', 'the package is named');
  assert.equal(typeof pin.version, 'string', 'the version is a string');
  assert.notEqual(pin.version, '', 'the version is named');
});

test('neither reader holds a second pin of the adapter version', () => {
  for (const file of readers) {
    assert.equal(secondPin.test(readFileSync(file, 'utf8')), false, `${file} must not pin the adapter version itself`);
  }
});

test('both readers take the pin from claude-adapter.json', () => {
  for (const file of readers) {
    assert.ok(readFileSync(file, 'utf8').includes('claude-adapter.json'), `${file} must read claude-adapter.json`);
  }
});
