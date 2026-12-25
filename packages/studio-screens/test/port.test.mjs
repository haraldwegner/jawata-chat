// The typed wrappers of the port: each calls the port method of its own name with the arguments it is given,
// answers what the port answers, and reaches the host only through setHost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as port from '../src/lib/api/port.ts';

const src = new URL('../src/lib/api/', import.meta.url);

/** Each wrapper of the table, with the arguments it is called with (the arguments of tauriAdapter.ts). */
const TABLE = [
  ['knowledgeStatus', []], ['resolutionStatus', []], ['fieldStatus', []], ['seatsView', []],
  ['seatChange', ['s1', { a: 1 }]], ['workflowView', []], ['brainsStatus', [['b1']]], ['brainProbe', ['b1', null]],
  ['conversationModels', ['b1']], ['updateSettings', [{ x: 1 }]], ['startupProblem', []], ['getDashboard', []],
  ['addProject', [{ p: 1 }]], ['setProjectWorkspace', [{ p: 1 }]], ['renameWorkspace', [{ p: 1 }]],
  ['setWorkspaceMaxHeap', ['w', 512]], ['setWorkspacePlansFolder', ['w', null]], ['setWorkspaceDebuggable', ['w', true]],
  ['deleteWorkspace', ['w']], ['renameProject', [{ p: 1 }]], ['deleteProject', ['id']], ['startAllRuntimes', []],
  ['stopAllRuntimes', []], ['reloadAllRuntimes', []], ['deleteAllProjects', []],
  ['discoverWorkspaceProjects', ['f.code-workspace']], ['scanFolderForProjects', ['/f']],
  ['importWorkspaceProjects', [{ p: 1 }]], ['permissionsView', []], ['savePermissions', [['a'], ['d'], ['e'], 'sh']],
  ['setAutostartOnBoot', [true]], ['redetectMcpClientPaths', []], ['downloadOrUpdateJawata', []],
  ['startRuntime', ['id']], ['stopRuntime', ['id']], ['getRuntimeStatus', ['id']], ['getServicesInventory', []],
  ['cleanLogs', []], ['cleanWorkspaces', []], ['cleanGeneratedData', []], ['probeServices', []],
  ['deployToAgents', [{ p: 1 }]], ['deploySeats', []], ['getQuitPromptContext', []],
  ['performQuitAction', ['cancel']], ['workspaceReadability', []], ['eclipseWorkspaces', []],
  ['forgetEclipseWorkspace', ['/p']], ['editorTheme', []], ['engineVersions', []], ['brainConnect', ['b1']],
  ['seatConfigSave', ['n']], ['seatConfigApply', ['n']], ['editorUpdatePrompts', []],
  ['answerEditorUpdate', ['id', true]], ['openDialog', [{ o: 1 }]], ['saveDialog', [{ o: 1 }]], ['version', []],
];

/** A port that records every call (its name and arguments) and answers the name of the method. */
function recordingPort() {
  const calls = [];
  const stub = {};
  for (const [name] of TABLE) {
    stub[name] = (...args) => { calls.push({ name, args }); return { answered: name }; };
  }
  return { stub, calls };
}

test('a wrapper called before setHost rejects with an error that names setHost', async () => {
  await assert.rejects(async () => port.knowledgeStatus(), /setHost/);
});

test('each wrapper calls the port method of its own name once, with its arguments, and returns the answer', async () => {
  const { stub, calls } = recordingPort();
  port.setHost({ port: stub, on: () => Promise.resolve(() => {}), openFolders: async () => null });
  for (const [name, args] of TABLE) {
    calls.length = 0;
    const answer = await port[name](...args);
    assert.deepEqual(calls, [{ name, args }], `${name} calls its port method once, with its arguments`);
    assert.deepEqual(answer, { answered: name }, `${name} returns the port's answer`);
  }
});

test('onEvent registers through the host\'s on and returns what it returned; openFolders goes through the host\'s openFolders', async () => {
  const unlisten = () => {};
  const registered = [];
  const answer = Promise.resolve(unlisten);
  const opened = [];
  port.setHost({
    port: recordingPort().stub,
    on: (name, handler) => { registered.push({ name, handler }); return answer; },
    openFolders: async (options) => { opened.push(options); return ['/a']; },
  });
  const handler = () => {};
  assert.equal(port.onEvent('project-changed', handler), answer);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].name, 'project-changed');
  assert.equal(registered[0].handler, handler);
  assert.deepEqual(await port.openFolders({ title: 'Pick' }), ['/a']);
  assert.deepEqual(opened, [{ title: 'Pick' }]);
});

test('port.ts and types.ts import neither @tauri-apps nor api/tauri (read as text)', () => {
  for (const file of ['port.ts', 'types.ts']) {
    const text = readFileSync(new URL(file, src), 'utf8');
    assert.doesNotMatch(text, /@tauri-apps/, `${file} imports @tauri-apps`);
    assert.doesNotMatch(text, /api\/tauri/, `${file} imports api/tauri`);
  }
});

test('experienceVerb(workspace, kind, args) calls the port once with the kind and the arguments plus the workspace, returns the answer, and leaves the caller\'s arguments unchanged', async () => {
  const calls = [];
  const stub = {
    experienceVerb: (...a) => { calls.push({ name: 'experienceVerb', a }); return { answered: 'experienceVerb' }; },
    fieldSetSilence: (...a) => { calls.push({ name: 'fieldSetSilence', a }); return { answered: 'fieldSetSilence' }; },
  };
  port.setHost({ port: stub, on: () => Promise.resolve(() => {}), openFolders: async () => null });
  const args = { limit: 200 };
  const answer = await port.experienceVerb('w1', 'list', args);
  assert.deepEqual(calls, [{ name: 'experienceVerb', a: ['list', { limit: 200, workspace: 'w1' }] }]);
  assert.deepEqual(answer, { answered: 'experienceVerb' });
  assert.deepEqual(args, { limit: 200 });
});

test('fieldSetSilence(workspace, null, silenced) calls the port once with the silenced switch and returns the answer', async () => {
  const calls = [];
  const stub = {
    experienceVerb: (...a) => { calls.push({ name: 'experienceVerb', a }); return { answered: 'experienceVerb' }; },
    fieldSetSilence: (...a) => { calls.push({ name: 'fieldSetSilence', a }); return { answered: 'fieldSetSilence' }; },
  };
  port.setHost({ port: stub, on: () => Promise.resolve(() => {}), openFolders: async () => null });
  const answer = await port.fieldSetSilence('w1', null, true);
  assert.deepEqual(calls, [{ name: 'fieldSetSilence', a: ['w1', true] }]);
  assert.deepEqual(answer, { answered: 'fieldSetSilence' });
  calls.length = 0;
  await port.fieldSetSilence('w1', null, false);
  assert.deepEqual(calls, [{ name: 'fieldSetSilence', a: ['w1', false] }]);
});

test('fieldSetSilence rejects with an Error naming nudges when a nudges switch is set, and naming silenced when silenced is missing, without calling the port', async () => {
  const calls = [];
  const stub = {
    experienceVerb: (...a) => { calls.push({ name: 'experienceVerb', a }); return { answered: 'experienceVerb' }; },
    fieldSetSilence: (...a) => { calls.push({ name: 'fieldSetSilence', a }); return { answered: 'fieldSetSilence' }; },
  };
  port.setHost({ port: stub, on: () => Promise.resolve(() => {}), openFolders: async () => null });
  await assert.rejects(() => port.fieldSetSilence('w1', true, null), (e) => e instanceof Error && /nudges/.test(e.message));
  await assert.rejects(() => port.fieldSetSilence('w1', false, true), (e) => e instanceof Error && /nudges/.test(e.message));
  await assert.rejects(() => port.fieldSetSilence('w1', null, null), (e) => e instanceof Error && /silenced/.test(e.message));
  assert.deepEqual(calls, []);
});
