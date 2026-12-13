import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const SKIP = new Set(['node_modules', 'dist']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const packageJsonPath = join(root, 'package.json');
const files = [
  ...walk(join(root, 'src')),
  ...walk(join(root, 'test')),
  packageJsonPath,
];

const NEW_NAME = ['Jawata', 'Project', 'Manager'].join(' ');
const OLD_PATTERN = new RegExp(
  ['Project', 'Control'].join(' ') + '|' + ['jawata', 'project(?! manager)'].join(' '),
  'i',
);

test('package.json description names the view Jawata Project Manager', () => {
  const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  assert.equal(pkg.description.includes(NEW_NAME), true);
  assert.equal(pkg.description.includes(['project', 'control', 'page'].join(' ')), false);
});

test('no file in src, test or package.json says the old view name', () => {
  const hits = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (OLD_PATTERN.test(text)) hits.push(relative(root, file));
  }
  assert.equal(hits.length === 0, true, 'files that still say the old name: ' + JSON.stringify(hits));
});
