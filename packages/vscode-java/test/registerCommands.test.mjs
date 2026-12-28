import assert from 'node:assert/strict';
import Module from 'node:module';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const MANIFEST_IDS = manifest.contributes.commands.map(c => c.command);
const HOSTS = ['../out/javaCommandsHost.js', '../out/projectCommandsHost.js'].map(p => require.resolve(p));

// A fake of the editor's commands: VS Code lists only the ids that have a handler; Theia lists every manifest id with no handler.
// Either variant throws from registerCommand when the id already has a handler.
function fakeVscode({ theia, foreign = [] }) {
  const handlers = new Map();
  const foreignHandler = () => 'foreign';
  for (const id of foreign) handlers.set(id, foreignHandler);
  return {
    handlers,
    foreignHandler,
    commands: {
      getCommands: async () => (theia ? [...MANIFEST_IDS] : [...handlers.keys()]),
      registerCommand: (id, handler) => {
        if (handlers.has(id)) throw new Error(`command '${id}' already exists`);
        handlers.set(id, handler);
        return { dispose() {} };
      },
      executeCommand: async (id, ...args) => handlers.get(id)?.(...args),
    },
    window: {},
    workspace: {},
    ConfigurationTarget: { Global: 1 },
    Uri: class {},
  };
}

// Loads one host module with the fakes in place; the host module is loaded fresh so it captures this fake.
function loadHost(fake, path) {
  for (const p of HOSTS) delete require.cache[p];
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode') return fake;
    if (request === 'vscode-languageclient/node') return { ExecuteCommandRequest: { type: {} } };
    return original.call(this, request, parent, isMain);
  };
  try {
    return require(path);
  } finally {
    Module._load = original;
  }
}

function logOf() {
  const lines = [];
  return { lines, appendLine: line => { lines.push(line); } };
}

const JAVA_IDS = () => {
  const { JAVA_COMMANDS } = require('../out/javaCommands.js');
  return [...JAVA_COMMANDS.map(c => c.id), 'java.runtimes.add'];
};
const PROJECT_IDS = () => {
  const { PROJECT_COMMANDS, PASTE_COMMAND_ID } = require('../out/projectCommands.js');
  return [...Object.keys(PROJECT_COMMANDS), PASTE_COMMAND_ID];
};

async function runJava(fake, log) {
  const host = loadHost(fake, '../out/javaCommandsHost.js');
  const context = { subscriptions: [] };
  await host.registerJavaCommands(context, () => undefined, async () => undefined, log);
  return context;
}

async function runProject(fake, log) {
  const host = loadHost(fake, '../out/projectCommandsHost.js');
  const context = { subscriptions: [] };
  await host.registerProjectCommands(context, () => undefined, log);
  return context;
}

test('registerEach calls register once per id, in the order of ids, and answers what each call returned', () => {
  const { registerEach } = require('../out/javaCommands.js');
  const calls = [];
  const result = registerEach(['a', 'b'], id => { calls.push(id); return `h-${id}`; });
  assert.deepEqual(calls, ['a', 'b']);
  assert.deepEqual(result, { registered: ['h-a', 'h-b'], skipped: [] });
});

test('registerEach lists an id whose register call throws as skipped, and still registers the ids after it', () => {
  const { registerEach } = require('../out/javaCommands.js');
  const result = registerEach(['a', 'b', 'c'], id => {
    if (id === 'b') throw new Error('already exists');
    return `h-${id}`;
  });
  assert.deepEqual(result.skipped, ['b']);
  assert.deepEqual(result.registered, ['h-a', 'h-c']);
});

test('VS Code variant: registerJavaCommands gives each of the six java ids a handler', async () => {
  const fake = fakeVscode({ theia: false });
  await runJava(fake, logOf());
  for (const id of JAVA_IDS()) assert.ok(fake.handlers.has(id), `${id} has no handler`);
});

test('Theia variant: registerJavaCommands gives each of the six java ids a handler although getCommands listed them', async () => {
  const fake = fakeVscode({ theia: true });
  await runJava(fake, logOf());
  for (const id of JAVA_IDS()) assert.ok(fake.handlers.has(id), `${id} has no handler`);
});

test('a foreign handler for one java id is kept, the other five are ours, and the log names the id left to the other extension', async () => {
  for (const theia of [false, true]) {
    const foreignId = 'java.workspace.compile';
    const fake = fakeVscode({ theia, foreign: [foreignId] });
    const log = logOf();
    await runJava(fake, log);
    assert.equal(fake.handlers.get(foreignId), fake.foreignHandler, `variant theia=${theia}: foreign handler replaced`);
    for (const id of JAVA_IDS().filter(i => i !== foreignId)) {
      assert.ok(fake.handlers.has(id), `variant theia=${theia}: ${id} has no handler`);
      assert.notEqual(fake.handlers.get(id), fake.foreignHandler, `variant theia=${theia}: ${id} is not ours`);
    }
    assert.ok(log.lines.includes(`java command ${foreignId} left to the extension that registered it`), `variant theia=${theia}: no log line`);
  }
});

test('VS Code variant: registerProjectCommands gives each project id and the paste id a handler', async () => {
  const fake = fakeVscode({ theia: false });
  await runProject(fake, logOf());
  for (const id of PROJECT_IDS()) assert.ok(fake.handlers.has(id), `${id} has no handler`);
});

test('Theia variant: registerProjectCommands gives each project id and the paste id a handler although getCommands listed them', async () => {
  const fake = fakeVscode({ theia: true });
  await runProject(fake, logOf());
  for (const id of PROJECT_IDS()) assert.ok(fake.handlers.has(id), `${id} has no handler`);
});

test('a foreign handler for one project id is kept, the others are ours, and the log names the id left to the other extension', async () => {
  for (const theia of [false, true]) {
    const foreignId = PROJECT_IDS()[0];
    const fake = fakeVscode({ theia, foreign: [foreignId] });
    const log = logOf();
    await runProject(fake, log);
    assert.equal(fake.handlers.get(foreignId), fake.foreignHandler, `variant theia=${theia}: foreign handler replaced`);
    for (const id of PROJECT_IDS().filter(i => i !== foreignId)) {
      assert.ok(fake.handlers.has(id), `variant theia=${theia}: ${id} has no handler`);
      assert.notEqual(fake.handlers.get(id), fake.foreignHandler, `variant theia=${theia}: ${id} is not ours`);
    }
    assert.ok(log.lines.includes(`java command ${foreignId} left to the extension that registered it`), `variant theia=${theia}: no log line`);
  }
});

test('the host modules hold no getCommands call and both call registerEach; javaCommands.ts holds no unclaimed', () => {
  const javaHost = readFileSync(new URL('../src/javaCommandsHost.ts', import.meta.url), 'utf8');
  const projectHost = readFileSync(new URL('../src/projectCommandsHost.ts', import.meta.url), 'utf8');
  const javaCommands = readFileSync(new URL('../src/javaCommands.ts', import.meta.url), 'utf8');
  assert.equal(javaHost.includes('getCommands('), false);
  assert.equal(projectHost.includes('getCommands('), false);
  assert.ok(javaHost.includes('registerEach'));
  assert.ok(projectHost.includes('registerEach'));
  assert.equal(javaCommands.includes('unclaimed'), false);
});
