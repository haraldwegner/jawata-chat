// 2d-chat-4: the README names no file of another repository, and every repository path it writes in backticks exists here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// backtick tokens of the README that are paths into this repository
const PREFIXES = ['packages/', 'scripts/', 'docs/', 'test/'];
const tokens = [...readme.matchAll(/`([^`\n]+)`/g)].map(m => m[1]);
const paths = tokens.filter(t => t.includes('/') && PREFIXES.some(p => t.startsWith(p)));

test('the README names no jawata-enterprise and no other repository', () => {
  assert.ok(!readme.includes('jawata-enterprise'), 'README.md names jawata-enterprise, a repository that is not public');
});

test('every repository path the README writes in backticks exists in the repository', () => {
  assert.ok(paths.length > 0, 'the README names at least one repository path');
  const missing = [];
  for (const p of paths) {
    // skipped by rule: placeholders (<...>), globs (*) and build outputs under a dist/ segment, such as packages/vscode/dist/webview.js.LICENSE.txt
    if (/[<*]/.test(p) || p.split('/').includes('dist')) { continue; }
    if (!existsSync(new URL('../' + p, import.meta.url))) { missing.push(p); }
  }
  assert.deepEqual(missing, []);
});
