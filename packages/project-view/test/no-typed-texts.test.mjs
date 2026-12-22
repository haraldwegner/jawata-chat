// No entry of the page puts a typed text into the chat: none of the five typed texts is in the page's source, and the built package
// exports none of them.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const NAMES = ['IMPORT_PROMPT', 'SET_UP_PROMPT', 'STARTUP_PROMPT', 'START_SPRINT_PROMPT', 'RELEASE_WORD'];

function sourceFiles(folder) {
  return readdirSync(folder).flatMap(name => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });
}

test('no file under packages/project-view/src contains one of the five typed texts', () => {
  const src = new URL('../src', import.meta.url).pathname;
  const hits = sourceFiles(src).flatMap(file => {
    const text = readFileSync(file, 'utf8');
    return NAMES.filter(name => text.includes(name)).map(name => `${file}: ${name}`);
  });
  assert.deepEqual(hits, []);
});

test('the built package index exports none of the five typed texts', async () => {
  const index = await import('../dist/index.js');
  const exported = NAMES.filter(name => Object.prototype.hasOwnProperty.call(index, name));
  assert.deepEqual(exported, []);
});
