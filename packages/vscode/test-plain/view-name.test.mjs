// The project view is named Jawata Sprint Dashboard in packages/vscode: the view's name and contextual title in package.json,
// the page's title and the extension's no-file message carry it, and no file of the package still uses an old name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));

// The old names are joined from parts at run time, so this file does not contain them itself.
const OLD_CONTROL = new RegExp(['Project', 'Control'].join(' '), 'i');
const OLD_JAWATA = new RegExp(['jawata', 'project'].join(' '), 'i');
const OLD_NAMES = [
  ['Jawata', 'Project', 'Manager'],
  ['Jawata', 'Sprint', 'Manager'],
  ['Sprint', 'Manager'],
  ['Project', 'Manager'],
].map(parts => parts.join(' '));
const NEW_NAME = 'Jawata Sprint Dashboard';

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

const holdsOldName = text => OLD_NAMES.filter(name => text.includes(name));

test('no file of packages/vscode (src, test-plain, package.json) uses an old name for the project view', () => {
  const offending = [];
  for (const file of scanned) {
    const text = readFileSync(file, 'utf8');
    if (OLD_CONTROL.test(text) || OLD_JAWATA.test(text)) { offending.push(relative(PACKAGE, file)); }
  }
  assert.deepEqual(offending, [], `files that still use an old name: ${offending.join(', ')}`);
});

test('the view jawataChat.project, in any group of contributes.views, is named Jawata Sprint Dashboard, and its contextual title too', () => {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
  const views = Object.values(manifest.contributes.views ?? {}).flat();
  const view = views.find(v => v.id === 'jawataChat.project');
  assert.ok(view, 'a view with the id jawataChat.project');
  assert.equal(view.name, NEW_NAME);
  assert.equal(view.contextualTitle, NEW_NAME);
});

test('the text of package.json holds none of the four old names', () => {
  const text = readFileSync(join(PACKAGE, 'package.json'), 'utf8');
  assert.deepEqual(holdsOldName(text), []);
});

test('the page of src/ui/projectPage.ts is titled Jawata Sprint Dashboard and holds none of the four old names', () => {
  const text = readFileSync(join(PACKAGE, 'src', 'ui', 'projectPage.ts'), 'utf8');
  assert.ok(text.includes('<title>' + NEW_NAME + '</title>'), 'the page title names the view');
  assert.deepEqual(holdsOldName(text), []);
});

test('src/extension.ts says Jawata Sprint Dashboard: no file at, and holds none of the four old names', () => {
  const text = readFileSync(join(PACKAGE, 'src', 'extension.ts'), 'utf8');
  assert.ok(text.includes(NEW_NAME + ': no file at'), 'the no-file message names the view');
  assert.deepEqual(holdsOldName(text), []);
});
