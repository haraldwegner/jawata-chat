import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { JAVA_COMMANDS, runJavaCommand, registerEach } = createRequire(import.meta.url)('../out/javaCommands.js');

function door(overrides = {}) {
  const calls = [];
  return {
    calls,
    execute: async (tool, args) => { calls.push(['execute', tool, args]); return 'answer'; },
    pickFolder: async () => '/picked/folder',
    restart: async () => { calls.push(['restart']); },
    ...overrides,
  };
}

test('java.projectConfiguration.update makes one refresh_workspace call with no arguments', async () => {
  const d = door();
  await runJavaCommand('java.projectConfiguration.update', d);
  assert.deepEqual(d.calls, [['execute', 'refresh_workspace', {}]]);
});

test('java.workspace.compile makes one compile_workspace call with clean false', async () => {
  const d = door();
  await runJavaCommand('java.workspace.compile', d);
  assert.deepEqual(d.calls, [['execute', 'compile_workspace', { clean: false }]]);
});

test('java.project.build makes one compile_workspace call with clean true', async () => {
  const d = door();
  await runJavaCommand('java.project.build', d);
  assert.deepEqual(d.calls, [['execute', 'compile_workspace', { clean: true }]]);
});

test('java.project.import.command adds the picked folder in one project call with action add and projectPath', async () => {
  const d = door();
  await runJavaCommand('java.project.import.command', d);
  assert.deepEqual(d.calls, [['execute', 'project', { action: 'add', projectPath: '/picked/folder' }]]);
});

test('no java command runs load_project, and the import command runs the project tool', () => {
  assert.equal(JAVA_COMMANDS.some(c => c.tool === 'load_project'), false);
  assert.equal(JAVA_COMMANDS.find(c => c.id === 'java.project.import.command').tool, 'project');
});

test('cancelling the folder pick makes no engine call and answers undefined', async () => {
  const d = door({ pickFolder: async () => undefined });
  assert.equal(await runJavaCommand('java.project.import.command', d), undefined);
  assert.deepEqual(d.calls, []);
});

test('java.clean.workspace calls refresh_workspace first and restarts the client once afterwards, in that order', async () => {
  const d = door();
  await runJavaCommand('java.clean.workspace', d);
  assert.deepEqual(d.calls, [['execute', 'refresh_workspace', {}], ['restart']]);
});

test('when the refresh of java.clean.workspace rejects, the client is not restarted and the rejection reaches the caller', async () => {
  const d = door({ execute: async () => { throw new Error('boom'); } });
  await assert.rejects(runJavaCommand('java.clean.workspace', d), /boom/);
  assert.deepEqual(d.calls, []);
});

test('an id that is not one of the five rejects with its message and makes no engine call', async () => {
  const d = door();
  await assert.rejects(runJavaCommand('java.nope', d), { message: 'unknown java command java.nope' });
  assert.deepEqual(d.calls, []);
});

test('registerEach calls register once per id, in the order of ids, and answers what each call returned', () => {
  const calls = [];
  const result = registerEach(['a', 'b'], id => { calls.push(id); return `h-${id}`; });
  assert.deepEqual(calls, ['a', 'b']);
  assert.deepEqual(result, { registered: ['h-a', 'h-b'], skipped: [] });
});

test('registerEach lists an id whose register call throws as skipped, and still registers the ids after it', () => {
  const result = registerEach(['a', 'b', 'c'], id => {
    if (id === 'b') throw new Error('already exists');
    return `h-${id}`;
  });
  assert.deepEqual(result.skipped, ['b']);
  assert.deepEqual(result.registered, ['h-a', 'h-c']);
});

test('the engine-backed commands together with java.runtimes.add are exactly the six ids the extension serves', () => {
  const ids = [...JAVA_COMMANDS.map(c => c.id), 'java.runtimes.add'].sort();
  assert.deepEqual(ids, ['java.clean.workspace', 'java.project.build', 'java.project.import.command', 'java.projectConfiguration.update', 'java.runtimes.add', 'java.workspace.compile'].sort());
});
