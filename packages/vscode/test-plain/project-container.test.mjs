// The project view has its own side bar category (container), not the Explorer.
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

test('the activity bar holds a jawata-project container with its title and an icon file that exists', () => {
  const entry = (containers.activitybar ?? []).find((c) => c.id === 'jawata-project');
  assert.ok(entry, 'no activitybar container with id jawata-project');
  assert.equal(entry.title, 'Jawata Project Manager');
  assert.ok(existsSync(join(pkgDir, entry.icon)), `icon file missing: ${entry.icon}`);
  const chat = (containers.activitybar ?? []).find((c) => c.id === 'jawata-chat');
  assert.ok(chat, 'no activitybar container jawata-chat');
  assert.notEqual(entry.icon, chat.icon, 'the project container shares the chat container icon');
});

test('the project view is listed under views jawata-project and not under views explorer', () => {
  const inContainer = (views['jawata-project'] ?? []).find((v) => v.id === 'jawataChat.project');
  assert.ok(inContainer, 'jawataChat.project is not under views jawata-project');
  assert.equal(inContainer.type, 'webview');
  assert.equal(inContainer.name, 'Jawata Project Manager');
  const inExplorer = (views.explorer ?? []).find((v) => v.id === 'jawataChat.project');
  assert.equal(inExplorer, undefined, 'jawataChat.project is still under views explorer');
});

test('the flat list of view ids keeps its manifest order', () => {
  const ids = Object.values(views).flat().map((v) => v.id);
  assert.deepEqual(ids, [
    'jawataChat.project',
    'jawata-chat-view',
    'jawata-chat-view-right',
    'jawata-chat-view-bottom',
    'jawata-agents-view',
    'jawata-btw-view',
    'jawata-consult-view',
  ]);
});

test('every views group key is the id of a container contributed in some group', () => {
  const containerIds = new Set(
    Object.values(containers).flat().map((c) => c.id),
  );
  for (const key of Object.keys(views)) {
    assert.ok(containerIds.has(key), `views key ${key} is no contributed container`);
  }
});
