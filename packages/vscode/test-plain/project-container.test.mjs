// The Jawata Sprint Dashboard is one category of the Explorer, where the folders are, and has no side bar of its own
// (signed sprint 28i D2: "A fold/unfold category in VS Code's left side bar"; 28i R1.1 D14: "the view as a category of the side
// bar"; ledger row 28i-UX-1). Until 0.2.30 this file pinned the opposite: a container of its own in the activity bar, and
// "not under views explorer"; he looked for the page in the Explorer and it was not there.
// Plain node test: reads packages/vscode/package.json and checks files on disk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const containers = pkg.contributes.viewsContainers;
const views = pkg.contributes.views;

/** The view groups that are VS Code's own places and need no container of ours. */
const HOST_PLACES = ['explorer'];

test('the project view is one category of the Explorer: a webview named Jawata Sprint Dashboard under views explorer', () => {
  const inExplorer = (views.explorer ?? []).filter((v) => v.id === 'jawataChat.project');
  assert.equal(inExplorer.length, 1, 'jawataChat.project is not under views explorer exactly once');
  assert.equal(inExplorer[0].type, 'webview');
  assert.equal(inExplorer[0].name, 'Jawata Sprint Dashboard');
  const elsewhere = Object.entries(views).filter(([place, list]) => place !== 'explorer' && list.some((v) => v.id === 'jawataChat.project')).map(([place]) => place);
  assert.deepEqual(elsewhere, [], 'jawataChat.project is also contributed outside the Explorer');
});

test('the project view has no side bar of its own: no container jawata-project in any place, and no container shows its icon', () => {
  const own = Object.values(containers).flat().filter((c) => c.id === 'jawata-project');
  assert.deepEqual(own, [], 'a container jawata-project is still contributed');
  assert.equal(views['jawata-project'], undefined, 'a views group jawata-project is still there');
  const showsIt = Object.values(containers).flat().filter((c) => c.icon === 'resources/project-icon.svg').map((c) => c.id);
  assert.deepEqual(showsIt, [], 'a container still shows the project icon in a bar');
  assert.ok((containers.activitybar ?? []).some((c) => c.id === 'jawata-chat'), 'the chat lost its own activity bar container');
});

test('the category keeps its own icon and title for the case that the person drags it out of the Explorer', () => {
  // The editor lets a person move any category into a bar of its own, and shows it there by the view's icon and contextual title.
  const view = (views.explorer ?? []).find((v) => v.id === 'jawataChat.project');
  assert.ok(view, 'jawataChat.project is not under views explorer');
  assert.equal(view.icon, 'resources/project-icon.svg');
  assert.ok(existsSync(join(pkgDir, view.icon)), `icon file missing: ${view.icon}`);
  assert.equal(view.contextualTitle, 'Jawata Sprint Dashboard');
});

test('the flat list of view ids keeps its manifest order', () => {
  const ids = Object.values(views).flat().map((v) => v.id);
  assert.deepEqual(ids, [
    'jawataChat.project',
    'jawataChat.screens',
    'jawataChat.wizard',
    'jawataChat.workspaces',
    'jawata-chat-view',
    'jawata-chat-view-right',
    'jawata-chat-view-bottom',
    'jawata-agents-view',
    'jawata-btw-view',
    'jawata-consult-view',
  ]);
});

test('the screens view is one category of the Explorer, directly after the project view, and contributed nowhere else', () => {
  const list = views.explorer ?? [];
  const screens = list.filter((v) => v.id === 'jawataChat.screens');
  assert.equal(screens.length, 1, 'jawataChat.screens is not under views explorer exactly once');
  assert.equal(screens[0].type, 'webview');
  assert.equal(screens[0].name, 'Jawata Screens');
  const after = list.findIndex((v) => v.id === 'jawataChat.project');
  assert.equal(list[after + 1]?.id, 'jawataChat.screens', 'jawataChat.screens does not come directly after jawataChat.project');
  const elsewhere = Object.entries(views).filter(([place, group]) => place !== 'explorer' && group.some((v) => v.id === 'jawataChat.screens')).map(([place]) => place);
  assert.deepEqual(elsewhere, [], 'jawataChat.screens is also contributed outside the Explorer');
});

test('every views group key is a place of the editor itself or the id of a container contributed in some group', () => {
  const containerIds = new Set(
    Object.values(containers).flat().map((c) => c.id),
  );
  for (const key of Object.keys(views)) {
    assert.ok(HOST_PLACES.includes(key) || containerIds.has(key), `views key ${key} is neither the editor's own place nor a contributed container`);
  }
});
