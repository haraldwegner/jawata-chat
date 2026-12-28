import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { PROJECT_COMMANDS, PASTE_COMMAND_ID, runProjectCommand, pasteAndFix, pastedJavaFiles } = createRequire(import.meta.url)('../out/projectCommands.js');

const UPDATE = 'java.project.updateSourceAttachment.command';
const ADD = 'java.project.addToSourcePath.command';
const REMOVE = 'java.project.removeFromSourcePath.command';
const LIST = 'java.project.listSourcePaths.command';
const MODULE = 'java.project.createModuleInfo.command';

/**
 * A project door that records what it was asked: the engine calls (calls), the picks the person was asked for (picks), the lines told
 * (told) and the lines logged (logged). Each pick answers the given uri of its kind, and the engine answers the given answer or fails.
 */
function doorOf(options = {}) {
  const { picks = {}, answer = { ok: true }, fail } = options;
  const folder = 'folder' in options ? options.folder : '/work/app';
  const calls = [];
  const picked = [];
  const told = [];
  const logged = [];
  const door = {
    execute: async (command, args) => {
      calls.push({ command, args });
      if (fail) { throw fail; }
      return answer;
    },
    workspaceFolder: () => folder,
    pick: async kind => { picked.push(kind); return picks[kind]; },
    tell: text => told.push(text),
    log: text => logged.push(text),
  };
  return { door, calls, picked, told, logged };
}

test('pastedJavaFiles answers a .java uri that the after listing holds and the before listing does not, when there are no events', () => {
  assert.deepEqual(pastedJavaFiles(['/a/Old.java'], ['/a/Old.java', '/a/New.java'], []), ['/a/New.java']);
});

test('pastedJavaFiles does not answer a uri that both listings hold', () => {
  assert.deepEqual(pastedJavaFiles(['/a/X.java'], ['/a/X.java'], []), []);
});

test('pastedJavaFiles answers the event uris first in their order, then the new uris of after in ascending order, a uri named by both once', () => {
  const before = ['/a/B.java'];
  const after = ['/a/B.java', '/a/Z.java', '/a/Y.java', '/a/D.java'];
  const events = ['/a/D.java', '/a/Q.java'];
  assert.deepEqual(pastedJavaFiles(before, after, events), ['/a/D.java', '/a/Q.java', '/a/Y.java', '/a/Z.java']);
});

test('pastedJavaFiles never answers a uri that does not end in .java, from an event or from the listing', () => {
  assert.deepEqual(pastedJavaFiles([], ['/a/notes.txt', '/a/A.java'], ['/a/readme.md']), ['/a/A.java']);
});

test('pastedJavaFiles answers an event uri that before also holds (a paste over an existing file), and equal lists with no events answer nothing', () => {
  assert.deepEqual(pastedJavaFiles(['/a/X.java'], ['/a/X.java'], ['/a/X.java']), ['/a/X.java']);
  assert.deepEqual(pastedJavaFiles(['/a/X.java'], ['/a/X.java'], []), []);
});

test('the five project commands are the five ids of the engine commands the extension registers', () => {
  assert.deepEqual(PROJECT_COMMANDS, {
    [UPDATE]: 'jawata.project.updateSourceAttachment',
    [ADD]: 'jawata.project.addToSourcePath',
    [REMOVE]: 'jawata.project.removeFromSourcePath',
    [LIST]: 'jawata.project.listSourcePaths',
    [MODULE]: 'jawata.project.createModuleInfo',
  });
  assert.equal(PASTE_COMMAND_ID, 'java.action.filesExplorerPasteAction');
});

test('updateSourceAttachment with a target and a picked sources folder makes one call with the target as libraryPath', async () => {
  const { door, calls, picked } = doorOf({ picks: { sources: '/src.jar' } });
  await runProjectCommand(UPDATE, door, '/lib/x.jar');
  assert.deepEqual(calls, [{ command: 'jawata.project.updateSourceAttachment',
    args: { projectPath: '/work/app', libraryPath: '/lib/x.jar', sourcePath: '/src.jar' } }]);
  assert.deepEqual(picked, ['sources']);
});

test('updateSourceAttachment without a target asks for the library first', async () => {
  const { door, picked } = doorOf({ picks: { library: '/lib/y.jar', sources: '/src.jar' } });
  await runProjectCommand(UPDATE, door);
  assert.deepEqual(picked, ['library', 'sources']);
});

test('updateSourceAttachment with the sources pick cancelled makes no call and answers undefined', async () => {
  const { door, calls } = doorOf({ picks: { sources: undefined } });
  assert.equal(await runProjectCommand(UPDATE, door, '/lib/x.jar'), undefined);
  assert.deepEqual(calls, []);
});

test('addToSourcePath with a target makes one call with that folder as folderPath', async () => {
  const { door, calls, picked } = doorOf();
  await runProjectCommand(ADD, door, '/work/app/gen');
  assert.deepEqual(calls, [{ command: 'jawata.project.addToSourcePath', args: { projectPath: '/work/app', folderPath: '/work/app/gen' } }]);
  assert.deepEqual(picked, []);
});

test('addToSourcePath without a target takes the folder from the folder pick', async () => {
  const { door, calls, picked } = doorOf({ picks: { folder: '/work/app/src2' } });
  await runProjectCommand(ADD, door);
  assert.deepEqual(picked, ['folder']);
  assert.deepEqual(calls, [{ command: 'jawata.project.addToSourcePath', args: { projectPath: '/work/app', folderPath: '/work/app/src2' } }]);
});

test('removeFromSourcePath with a target makes one call with that folder as folderPath', async () => {
  const { door, calls } = doorOf();
  await runProjectCommand(REMOVE, door, '/work/app/gen');
  assert.deepEqual(calls, [{ command: 'jawata.project.removeFromSourcePath', args: { projectPath: '/work/app', folderPath: '/work/app/gen' } }]);
});

test('removeFromSourcePath without a target takes the folder from the folder pick', async () => {
  const { door, calls } = doorOf({ picks: { folder: '/work/app/src2' } });
  await runProjectCommand(REMOVE, door);
  assert.deepEqual(calls, [{ command: 'jawata.project.removeFromSourcePath', args: { projectPath: '/work/app', folderPath: '/work/app/src2' } }]);
});

test('addToSourcePath with the folder pick cancelled makes no call', async () => {
  const { door, calls } = doorOf({ picks: { folder: undefined } });
  assert.equal(await runProjectCommand(ADD, door), undefined);
  assert.deepEqual(calls, []);
});

test('listSourcePaths makes one call with the workspace folder and logs the answer as JSON', async () => {
  const answer = { ok: true, sourcePaths: ['/work/app/src'] };
  const { door, calls, logged } = doorOf({ answer });
  await runProjectCommand(LIST, door);
  assert.deepEqual(calls, [{ command: 'jawata.project.listSourcePaths', args: { projectPath: '/work/app' } }]);
  assert.equal(logged.length, 1);
  assert.deepEqual(JSON.parse(logged[0]), answer);
});

test('createModuleInfo uses the target as projectPath when there is one', async () => {
  const { door, calls } = doorOf();
  await runProjectCommand(MODULE, door, '/work/other');
  assert.deepEqual(calls, [{ command: 'jawata.project.createModuleInfo', args: { projectPath: '/work/other' } }]);
});

test('createModuleInfo without a target uses the workspace folder as projectPath', async () => {
  const { door, calls } = doorOf();
  await runProjectCommand(MODULE, door);
  assert.deepEqual(calls, [{ command: 'jawata.project.createModuleInfo', args: { projectPath: '/work/app' } }]);
});

test('with no workspace folder and no target no call is made, the person is told to open a folder, and undefined is answered', async () => {
  const { door, calls, told } = doorOf({ folder: undefined });
  assert.equal(await runProjectCommand(MODULE, door), undefined);
  assert.deepEqual(calls, []);
  assert.ok(told.some(text => text.includes('open a folder first')), `told: ${JSON.stringify(told)}`);
});

test('an engine answer with ok false is told with its message and answered unchanged', async () => {
  const answer = { ok: false, message: 'm' };
  const { door, told } = doorOf({ answer });
  assert.deepEqual(await runProjectCommand(MODULE, door), answer);
  assert.ok(told.some(text => text.includes('m')), `told: ${JSON.stringify(told)}`);
});

test('an engine answer with ok true is told once', async () => {
  const { door, told } = doorOf({ answer: { ok: true } });
  await runProjectCommand(MODULE, door);
  assert.equal(told.length, 1);
});

test('an unknown id rejects with unknown project command and makes no call', async () => {
  const { door, calls } = doorOf();
  await assert.rejects(runProjectCommand('java.project.nope', door), { message: 'unknown project command java.project.nope' });
  assert.deepEqual(calls, []);
});

/**
 * A paste door: paste answers the uris given, execute answers the answer given for each uri (null when none) or rejects with the error
 * given for it, and apply and tell are recorded.
 */
function pasteDoorOf({ uris, answers = {}, fail = {} }) {
  const calls = [];
  const applied = [];
  const told = [];
  const door = {
    paste: async () => uris,
    execute: async (command, args) => {
      calls.push({ command, args });
      if (fail[args.uri]) { throw fail[args.uri]; }
      return answers[args.uri] ?? null;
    },
    apply: async edit => { applied.push(edit); },
    tell: text => told.push(text),
  };
  return { door, calls, applied, told };
}

test('pasteAndFix makes one pasteJavaFile call per pasted .java file, in order', async () => {
  const { door, calls } = pasteDoorOf({ uris: ['file:///w/A.java', 'file:///w/B.java'] });
  await pasteAndFix(door);
  assert.deepEqual(calls, [
    { command: 'jawata.pasteJavaFile', args: { uri: 'file:///w/A.java' } },
    { command: 'jawata.pasteJavaFile', args: { uri: 'file:///w/B.java' } },
  ]);
});

test('pasteAndFix makes no call for a pasted .txt file', async () => {
  const { door, calls } = pasteDoorOf({ uris: ['file:///w/notes.txt'] });
  await pasteAndFix(door);
  assert.deepEqual(calls, []);
});

test('pasteAndFix applies nothing for a null answer and applies a WorkspaceEdit answer once', async () => {
  const edit = { changes: { 'file:///w/B.java': [{ range: {}, newText: 'package b;' }] } };
  const { door, applied } = pasteDoorOf({ uris: ['file:///w/A.java', 'file:///w/B.java'], answers: { 'file:///w/B.java': edit } });
  await pasteAndFix(door);
  assert.deepEqual(applied, [edit]);
});

test('pasteAndFix tells a rejected call and still handles the next file', async () => {
  const { door, calls, told } = pasteDoorOf({ uris: ['file:///w/A.java', 'file:///w/B.java'], fail: { 'file:///w/A.java': new Error('boom') } });
  await pasteAndFix(door);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].args.uri, 'file:///w/B.java');
  assert.ok(told.some(text => text.includes('boom')), `told: ${JSON.stringify(told)}`);
});

test('pasteAndFix answers the number of edits applied', async () => {
  const edit = { changes: {} };
  const { door } = pasteDoorOf({ uris: ['file:///w/A.java', 'file:///w/B.java'], answers: { 'file:///w/A.java': edit, 'file:///w/B.java': edit } });
  assert.equal(await pasteAndFix(door), 2);
});
