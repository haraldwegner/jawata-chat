import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { JAVA_COMMANDS, runJavaCommand, unclaimed } = createRequire(import.meta.url)('../out/javaCommands.js');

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

test('java.project.import.command passes the picked folder as projectPath in one load_project call', async () => {
  const d = door();
  await runJavaCommand('java.project.import.command', d);
  assert.deepEqual(d.calls, [['execute', 'load_project', { projectPath: '/picked/folder' }]]);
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

test('unclaimed keeps the ids no other extension registered, in their order', () => {
  assert.deepEqual(unclaimed(['a', 'b', 'c'], ['b']), ['a', 'c']);
});

test('the engine-backed commands together with java.runtimes.add are exactly the six ids the extension serves', () => {
  const ids = [...JAVA_COMMANDS.map(c => c.id), 'java.runtimes.add'].sort();
  assert.deepEqual(ids, ['java.clean.workspace', 'java.project.build', 'java.project.import.command', 'java.projectConfiguration.update', 'java.runtimes.add', 'java.workspace.compile'].sort());
});
