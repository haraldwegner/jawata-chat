// The project view's name is Jawata Project Manager everywhere in packages/vscode: no file of the package's source, plain tests or
// package.json still uses an old name, and the view with the id jawataChat.project carries the new name in its contribution.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));

// The old names are joined from parts at run time, so this file does not contain them itself.
const OLD_CONTROL = new RegExp(['Project', 'Control'].join(' '), 'i');
const OLD_JAWATA = new RegExp(`${['jawata', 'project'].join(' ')}(?! manager)`, 'i');

const SKIPPED = new Set(['node_modules', 'dist', 'out']);

function filesUnder(folder, keep) {
  const found = [];
  for (const name of readdirSync(folder)) {
    if (SKIPPED.has(name)) { continue; }
    const full = join(folder, name);
    if (statSync(full).isDirectory()) { found.push(...filesUnder(full, keep)); } else if (keep(name)) { found.push(full); }
  }
  return found;
}

const scanned = [
  ...filesUnder(join(PACKAGE, 'src'), name => name.endsWith('.ts')),
  ...filesUnder(join(PACKAGE, 'test-plain'), name => name.endsWith('.mjs') || name.endsWith('.ts')),
  join(PACKAGE, 'package.json'),
];

test('no file of packages/vscode (src, test-plain, package.json) uses an old name for the project view', () => {
  const offending = [];
  for (const file of scanned) {
    const text = readFileSync(file, 'utf8');
    if (OLD_CONTROL.test(text) || OLD_JAWATA.test(text)) { offending.push(relative(PACKAGE, file)); }
  }
  assert.deepEqual(offending, [], `files that still use an old name: ${offending.join(', ')}`);
});

test('the view jawataChat.project, in any group of contributes.views, is named Jawata Project Manager', () => {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
  const views = Object.values(manifest.contributes.views ?? {}).flat();
  const view = views.find(v => v.id === 'jawataChat.project');
  assert.ok(view, 'a view with the id jawataChat.project');
  assert.equal(view.name, 'Jawata Project Manager');
});
