// The plans-folder entries of the manifest: both commands are contributed with their titles, the right-click menu holds exactly
// their two entries, the command palette hides them, the extension source registers them, and every command carries our prefix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TITLE_ENTRIES } from '@jawata/acp-contract';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
const contributes = manifest.contributes;
const PREFIX = 'jawataChat.';

test('both plans-folder commands are contributed with exactly their titles and our prefix', () => {
  const commands = contributes.commands;
  const start = commands.find(c => c.command === 'jawataChat.startSprint');
  const use = commands.find(c => c.command === 'jawataChat.usePlansFolder');
  assert.deepStrictEqual(start, { command: 'jawataChat.startSprint', title: 'Start a sprint' });
  assert.deepStrictEqual(use, { command: 'jawataChat.usePlansFolder', title: 'Use as plans folder' });
});

test('the explorer/context menu holds exactly the two plans-folder entries, in order, with their when and group', () => {
  assert.deepStrictEqual(contributes.menus['explorer/context'], [
    { command: 'jawataChat.startSprint', when: 'resourcePath in jawataChat.plansFolderPaths && (explorerResourceIsFolder || resourceExtname == .md)', group: 'jawata@1' },
    { command: 'jawataChat.usePlansFolder', when: 'explorerResourceIsFolder', group: 'jawata@2' },
  ]);
});

test('the extension keeps the context list jawataChat.plansFolderPaths that the Start a sprint entry reads, and has no prompt channel for the project page', () => {
  const source = readFileSync(join(PACKAGE, 'src', 'extension.ts'), 'utf8');
  assert.ok(source.includes("'jawataChat.plansFolderPaths'"), 'the context list is set');
  assert.ok(source.includes("'setContext'"), 'through setContext');
  assert.ok(!/prompt:\s*text\s*=>/.test(source), 'the plug is given no prompt');
});

test('the command palette hides each of the two plans-folder commands with the when text false', () => {
  const palette = contributes.menus.commandPalette ?? [];
  for (const id of ['jawataChat.startSprint', 'jawataChat.usePlansFolder']) {
    const entry = palette.find(e => e.command === id);
    assert.ok(entry, `${id} is listed in the command palette`);
    assert.strictEqual(entry.when, 'false', `${id} is hidden from the palette`);
  }
});

test('the extension source registers each of the two plans-folder commands', () => {
  const source = readFileSync(join(PACKAGE, 'src', 'extension.ts'), 'utf8');
  assert.ok(source.includes("registerCommand('jawataChat.startSprint'"), 'startSprint is registered');
  assert.ok(source.includes("registerCommand('jawataChat.usePlansFolder'"), 'usePlansFolder is registered');
});

test('every command id named in explorer/context is among the contributed commands', () => {
  const contributed = contributes.commands.map(c => c.command);
  for (const entry of contributes.menus['explorer/context']) {
    assert.ok(contributed.includes(entry.command), `${entry.command} is contributed`);
  }
});

test('no contributed command of the package lacks the prefix jawataChat.', () => {
  const foreign = contributes.commands.map(c => c.command).filter(c => !c.startsWith(PREFIX));
  assert.deepStrictEqual(foreign, []);
});

test('the project view title bar holds a refresh entry naming the command titled exactly Ask main to bring the project status up to date', () => {
  const entries = contributes.menus['view/title'] ?? [];
  const entry = entries.find(e => typeof e.when === 'string' && e.when.includes('view == jawataChat.project'));
  assert.ok(entry, 'a view/title entry for jawataChat.project exists');
  const command = contributes.commands.find(c => c.command === entry.command);
  assert.ok(command, `${entry.command} is contributed`);
  assert.strictEqual(command.title, 'Ask main to bring the project status up to date');
  assert.strictEqual(command.icon, '$(refresh)');
});

test('the refresh command is hidden from the command palette with the when text false', () => {
  const refresh = (contributes.menus['view/title'] ?? []).find(e => typeof e.when === 'string' && e.when.includes('view == jawataChat.project'));
  const palette = contributes.menus.commandPalette ?? [];
  const entry = palette.find(e => e.command === refresh?.command);
  assert.ok(entry, 'the refresh command is listed in the command palette');
  assert.strictEqual(entry.when, 'false');
});

test('Import existing sprints… is contributed with its title and sits in the title bar overflow, outside the navigation group, hidden from the palette', () => {
  const command = contributes.commands.find(c => c.command === 'jawataChat.importExistingSprints');
  assert.ok(command, 'jawataChat.importExistingSprints is contributed');
  assert.strictEqual(command.title, 'Import existing sprints…');
  const entry = (contributes.menus['view/title'] ?? []).find(e => e.command === 'jawataChat.importExistingSprints');
  assert.ok(entry, 'a view/title entry for the import command exists');
  assert.strictEqual(entry.when, 'view == jawataChat.project');
  assert.notStrictEqual(entry.group, 'navigation', 'the entry is outside the navigation group');
  const palette = (contributes.menus.commandPalette ?? []).find(e => e.command === 'jawataChat.importExistingSprints');
  assert.ok(palette, 'the import command is listed in the command palette');
  assert.strictEqual(palette.when, 'false');
});

// The plug contract declares the three title entries once (@jawata/acp-contract, TITLE_ENTRIES: id and words); this host adds only the menu group of each, which is its own chrome.
const FOLDER_GROUPS = ['folders@1', 'folders@2', 'folders@3'];
const FOLDER_COMMANDS = TITLE_ENTRIES.map((entry, i) => [entry.id, entry.title, FOLDER_GROUPS[i]]);

test('the per-host contract test runs over the three entries of the plug contract, none left out', () => {
  assert.strictEqual(FOLDER_COMMANDS.length, 3);
  assert.deepStrictEqual(FOLDER_COMMANDS.map(([id]) => id), ['jawataChat.openPlansFolder', 'jawataChat.changePlansFolder', 'jawataChat.openWorkflowFile']);
});

test('the three folder commands are contributed with exactly their titles', () => {
  for (const [id, title] of FOLDER_COMMANDS) {
    const command = contributes.commands.find(c => c.command === id);
    assert.ok(command, `${id} is contributed`);
    assert.strictEqual(command.title, title);
  }
});

test('each folder command has a view/title entry for the project view, outside navigation, and the three sort in order', () => {
  const entries = contributes.menus['view/title'] ?? [];
  for (const [id, , group] of FOLDER_COMMANDS) {
    const entry = entries.find(e => e.command === id);
    assert.ok(entry, `${id} has a view/title entry`);
    assert.strictEqual(entry.when, 'view == jawataChat.project');
    assert.strictEqual(entry.group, group);
    assert.notStrictEqual(entry.group, 'navigation');
  }
  const groups = FOLDER_COMMANDS.map(([id]) => entries.find(e => e.command === id).group);
  assert.deepStrictEqual(groups, [...groups].sort());
});

test('each folder command is listed in the command palette with the when text false', () => {
  const palette = contributes.menus.commandPalette ?? [];
  for (const [id] of FOLDER_COMMANDS) {
    const entry = palette.find(e => e.command === id);
    assert.ok(entry, `${id} is listed in the command palette`);
    assert.strictEqual(entry.when, 'false');
  }
});

test('jawataChat.releaseNow is not among the contributed commands', () => {
  assert.equal(contributes.commands.find(c => c.command === 'jawataChat.releaseNow'), undefined);
});

test('there is no view/title entry for jawataChat.releaseNow', () => {
  assert.equal((contributes.menus['view/title'] ?? []).find(e => e.command === 'jawataChat.releaseNow'), undefined);
});

test('there is no commandPalette entry for jawataChat.releaseNow', () => {
  assert.equal((contributes.menus.commandPalette ?? []).find(e => e.command === 'jawataChat.releaseNow'), undefined);
});

test('the extension source names neither jawataChat.releaseNow nor jawataChat.releaseBound', () => {
  const source = readFileSync(join(PACKAGE, 'src', 'extension.ts'), 'utf8');
  assert.ok(!source.includes('jawataChat.releaseNow'), 'extension.ts does not name jawataChat.releaseNow');
  assert.ok(!source.includes('jawataChat.releaseBound'), 'extension.ts does not name jawataChat.releaseBound');
});
