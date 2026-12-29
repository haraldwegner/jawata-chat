import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import http from 'node:http';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Sprint 28h stage 21 (j): the extension itself, run against a stand-in for the editor's API (the compiled module is loaded with 'vscode' and
// the language client replaced), so that what reaches the language server's launch and what is written to the log can be read.
const require = createRequire(import.meta.url);
import { handoffId, windowRegister } from '@jawata/studio-start';
import { waitForStandIns } from './support/stand-in-done.mjs';
const fakeStudio = fileURLToPath(new URL('./support/fake-studio.cjs', import.meta.url));
const SECRET = 'KEY-ext-77be1-do-not-log';

const cleanups = [];
afterEach(async () => { windowRegister().clear(); for (const c of cleanups.splice(0)) { await c(); } });

// 2026-12-29: the real ports' `refused` probe (studio-start/src/studio.ts: member at line 74, implementation at line 594; git log -S finds no
// earlier commit that added it, at HEAD b3281ae it sits in the moved launcher) reads 401 or 403 as another workspace's engine. This stand-in is the
// window's own engine and answered 401 to everything, so the window was told it belonged to another workspace. It now accepts the window's key (200).
async function engineService() {
  const server = http.createServer((_q, r) => { r.statusCode = 200; r.end('x'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

/** Loads the extension with the editor replaced; returns what it did. */
function editor({ settings, folders, installed = [], warningAnswer, failStart = [] }) {
  const log = [];
  const warnings = [];
  const warningButtons = [];
  const executed = [];
  const infos = [];
  const clients = [];
  const subscriptions = [];
  const commandNames = [];
  const commandHandlers = [];
  const requests = [];
  const libraryDefault = [];
  const defaultNext = (command, args) => { libraryDefault.push({ command, args }); return undefined; };
  const debugFactories = {};
  const controllers = [];
  const folderListeners = [];
  const config = (section) => ({ get: (key, fallback) => settings[`${section}.${key}`] ?? fallback });
  const vscode = {
    window: {
      createOutputChannel: () => ({ appendLine: (l) => { log.push(l); }, show() {}, dispose() {} }),
      showWarningMessage: (m, ...buttons) => { warnings.push(m); warningButtons.push(buttons); return Promise.resolve(warningAnswer?.(m, buttons)); },
      showInformationMessage: (m) => { infos.push(m); return Promise.resolve(undefined); },
      withProgress: (_o, job) => job(),
      registerTreeDataProvider: () => ({ dispose() {} }),
    },
    workspace: {
      getConfiguration: config,
      workspaceFolders: folders.map(fsPath => ({ uri: { scheme: 'file', fsPath } })),
      registerTextDocumentContentProvider: () => ({ dispose() {} }),
      onDidChangeWorkspaceFolders: (listener) => { folderListeners.push(listener); return { dispose() {} }; },
      createFileSystemWatcher: () => ({ onDidCreate() {}, onDidChange() {}, onDidDelete() {}, dispose() {} }),
      // 2026-12-29: jawata-java's engineSettingsHost.ts (line 49) calls workspace.onDidChangeConfiguration; this stand-in had
      // none, so the call threw. No commit that added the call is named here; the stand-in only needs the member to exist.
      onDidChangeConfiguration: () => ({ dispose() {} }),
    },
    extensions: { all: installed },
    env: { sessionId: 'window-session-1' },
    commands: { registerCommand: (name, handler) => { commandNames.push(name); commandHandlers.push({ name, handler }); return { dispose() {} }; }, executeCommand: (...args) => { executed.push(args); return Promise.resolve(undefined); } },
    ProgressLocation: { Notification: 15 },
    EventEmitter: class { event = () => ({ dispose() {} }); fire() {} },
    Uri: { parse: (s) => s },
    Position: class {},
    Range: class {},
    Location: class {},
    TestMessage: class {},
    TestRunProfileKind: { Run: 1 },
    Disposable: class { constructor(fn) { this.dispose = fn ?? (() => {}); } static from(...parts) { return new this(() => parts.forEach(p => p?.dispose?.())); } },
    DebugAdapterExecutable: class { constructor(command, args, options) { this.command = command; this.args = args; this.options = options; } },
    debug: {
      registerDebugAdapterDescriptorFactory: (type, factory) => { debugFactories[type] = factory; return { dispose() {} }; },
      registerDebugConfigurationProvider: () => ({ dispose() {} }),
      onDidReceiveDebugSessionCustomEvent: () => ({ dispose() {} }),
      onDidTerminateDebugSession: () => ({ dispose() {} }),
    },
    tests: {
      createTestController: (id) => { controllers.push(id); return { items: { replace() {} }, createRunProfile() {}, dispose() {} }; },
    },
  };
  class LanguageClient {
    constructor(id, name, server, options) { this.id = id; this.name = name; this.server = server; this.options = options; this.starts = 0; this.stops = 0; clients.push(this); }
    protocol2CodeConverter = { asWorkspaceEdit: () => undefined };
    // as the library does (executeCommand.js lines 45-52): each command the server lists is registered, and a call goes through the middleware's executeCommand when it has one
    async start() {
      this.starts++;
      if (failStart.includes(this.id)) { throw new Error(`${this.id} stand-in refused to start`); }
      // only the Java server lists a command, so the C++ server adds no registration
      for (const command of this.id === 'jawataJava' ? ['jawata.refactor'] : []) {
        vscode.commands.registerCommand(command, (...args) => (this.options.middleware?.executeCommand
          ? this.options.middleware.executeCommand(command, args, defaultNext)
          : defaultNext(command, args)));
      }
    }
    async stop() { this.stops++; }
    sendRequest(method, params) { requests.push({ method, params }); return Promise.resolve(null); }
  }
  const load = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'vscode') { return vscode; }
    if (request === 'vscode-languageclient/node') { return { LanguageClient, TransportKind: { stdio: 0 } }; }
    return load.call(this, request, ...rest);
  };
  // every module that imports the editor's API holds the stand-in it was first loaded with, so each is loaded afresh with this one
  for (const loaded of ['extension', 'features', 'projectsView']) { delete require.cache[require.resolve(`../out/${loaded}.js`)]; }
  const extension = require('../out/extension.js');
  Module._load = load;
  const changeFolders = (now) => {
    vscode.workspace.workspaceFolders = now.map(fsPath => ({ uri: { scheme: 'file', fsPath } }));
    for (const listener of folderListeners) { listener({ added: [], removed: [] }); }
  };
  return { extension, log, warnings, warningButtons, executed, infos, clients, commandNames, commandHandlers, requests, libraryDefault, debugFactories, controllers, changeFolders, context: { subscriptions } };
}

function setup(steps, withHandoff = true) {
  const dir = mkdtempSync(join(tmpdir(), 'jawata-ext-'));
  // the stand-in studio is a detached child nothing awaits: it may still write its answer file when the test ends, so the folder is removed only once every stand-in started in it has finished its last step
  cleanups.push(async () => { await waitForStandIns(dir); rmSync(dir, { recursive: true, force: true }); });
  const folder = realpathSync(dir);
  const studio = { command: process.execPath, args: [fakeStudio, '--config', JSON.stringify({ dir, steps })], ...(withHandoff ? { handoffDir: dir } : {}) };
  const launches = () => existsSync(join(dir, 'launches.jsonl')) ? readFileSync(join(dir, 'launches.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return { dir, folder, studio, launches };
}

/** Activates the extension with a studio that is ready at once; returns the fake editor and the engine address. */
async function twoClients(failStart = []) {
  const mine = await engineService();
  const s = setup([{ afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }]);
  const server = { command: 'java', args: ['-jar', 'jawata.jar', '--lsp'], env: { KEEP: '1' } };
  const e = editor({ settings: { 'jawataJava.server': server, 'jawataJava.studio': s.studio }, folders: [s.dir], failStart });
  await e.extension.activate(e.context);
  return { e, mine };
}

test('the window gets two language clients: Java for java files with --lsp, and C++ for cpp and c files with --lsp-cpp, same command and environment, each started once', async () => {
  const { e, mine } = await twoClients();
  assert.deepEqual(e.clients.map(c => c.id), ['jawataJava', 'jawataCpp']);
  const [java, cpp] = e.clients;
  assert.deepEqual(java.options.documentSelector, [{ scheme: 'file', language: 'java' }]);
  assert.deepEqual(cpp.options.documentSelector, [{ scheme: 'file', language: 'cpp' }, { scheme: 'file', language: 'c' }]);
  assert.deepEqual(java.server.args, ['-jar', 'jawata.jar', '--lsp']);
  assert.deepEqual(cpp.server.args, ['-jar', 'jawata.jar', '--lsp-cpp']);
  assert.equal(cpp.server.command, java.server.command);
  assert.equal(cpp.server.options.env.JAWATA_URL, mine, 'the studio\'s engine, as the Java server has it');
  assert.deepEqual(cpp.server.options.env, java.server.options.env);
  assert.deepEqual([java.starts, cpp.starts], [1, 1]);
  await e.extension.deactivate();
});

test('a C++ client that fails to start is logged in one line, and the Java client keeps running with no warning', async () => {
  const { e } = await twoClients(['jawataCpp']);
  const [java, cpp] = e.clients;
  assert.deepEqual([java.starts, java.stops], [1, 0], 'the Java client is started and not stopped');
  assert.equal(cpp.starts, 1);
  const lines = e.log.filter(l => l.startsWith('jawata C++ language server'));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /did not start: jawataCpp stand-in refused to start/);
  assert.equal(e.warnings.length, 0, 'no warning is shown for the C++ server');
  await e.extension.deactivate();
});

test('deactivate stops both clients, each once', async () => {
  const { e } = await twoClients();
  await e.extension.deactivate();
  assert.deepEqual(e.clients.map(c => c.stops), [1, 1]);
});

test('restarting the server stops both clients and starts two new ones, Java first', async () => {
  const { e } = await twoClients();
  const restart = e.commandHandlers.find(h => h.name === 'jawataJava.restartServer');
  await restart.handler();
  assert.deepEqual(e.clients.map(c => c.id), ['jawataJava', 'jawataCpp', 'jawataJava', 'jawataCpp']);
  assert.deepEqual(e.clients.map(c => c.stops), [1, 1, 0, 0]);
  assert.deepEqual(e.clients.map(c => c.starts), [1, 1, 1, 1]);
  await e.extension.deactivate();
});

test('a refused server setting starts neither client, and the one warning, the install line, is shown', async () => {
  const mine = await engineService();
  const s = setup([{ afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }]);
  const e = editor({ settings: { 'jawataJava.server': { args: ['--lsp'] }, 'jawataJava.studio': s.studio }, folders: [s.dir] });
  await e.extension.activate(e.context);
  // 2026-12-29: a missing or empty server command now shows the wizard line with the Install button, not a sentence naming the setting; pinned by no-engine-notice.test.mjs lines 11 to 17.
  assert.equal(e.clients.length, 0);
  assert.equal(e.warnings.filter(w => /jawata is not installed or not running/.test(w)).length, 1);
});

test('jawata Java hands the window\'s folders to the studio and starts the language server with the engine the studio names; the key is in no log line or message', async () => {
  const mine = await engineService();
  const configured = await engineService();
  const s = setup([{ afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }]);
  const server = { command: 'java', args: ['-jar', 'jawata.jar', '--lsp'], env: { JAWATA_URL: configured, JAWATA_KEY: 'the-key-in-the-setting', KEEP: '1' } };
  const e = editor({ settings: { 'jawataJava.server': server, 'jawataJava.studio': s.studio }, folders: [s.dir] });
  await e.extension.activate(e.context);
  assert.equal(e.clients.length, 2);
  const env = e.clients[0].server.options.env;
  assert.equal(env.JAWATA_URL, mine, 'the studio\'s engine, not the setting\'s');
  assert.equal(env.JAWATA_KEY, SECRET);
  assert.equal(env.KEEP, '1');
  assert.deepEqual(server.env, { JAWATA_URL: configured, JAWATA_KEY: 'the-key-in-the-setting', KEEP: '1' }, 'the setting itself is not written to');
  assert.deepEqual(s.launches().map(l => l.folders), [[s.folder]]);
  assert.equal(s.launches()[0].id, handoffId([s.folder]));
  const everythingSaid = JSON.stringify([e.log, e.warnings, e.infos]);
  assert.ok(!everythingSaid.includes(SECRET), 'the key is not in the log, a warning or a message');
  assert.ok(!everythingSaid.includes(mine), 'nor is the address');
  assert.ok(e.log.some(l => l.startsWith('studio: ready:')), e.log.join('\n'));
  await e.extension.deactivate();
});

test('his word 2026-11-20: a folder the window opens later is handed to the studio again, so jawata\'s agents reach it without a restart, also in a window that has only jawata Java', async () => {
  const mine = await engineService();
  const s = setup([{ afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }, { afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }, { afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }]);
  const later = realpathSync(mkdtempSync(join(tmpdir(), 'jawata-ext-later-')));
  cleanups.push(() => rmSync(later, { recursive: true, force: true }));
  const e = editor({ settings: { 'jawataJava.server': { command: 'java', args: ['--lsp'], env: {} }, 'jawataJava.studio': s.studio }, folders: [s.dir] });
  await e.extension.activate(e.context);
  assert.deepEqual(s.launches().map(l => l.folders), [[s.folder]], 'CONTROL: the start handed the folders once');
  e.changeFolders([s.dir, later]);
  for (let i = 0; i < 100 && s.launches().length < 2; i++) { await new Promise(resolve => setTimeout(resolve, 50)); }
  assert.deepEqual(s.launches().map(l => l.folders), [[s.folder], [s.folder, later]], 'the changed folders were not handed to the studio');
  // audit 2026-11-20 (bug A): back to the first set of folders, which an earlier answer was for, is handed again
  e.changeFolders([s.dir]);
  for (let i = 0; i < 100 && s.launches().length < 3; i++) { await new Promise(resolve => setTimeout(resolve, 50)); }
  assert.deepEqual(s.launches().map(l => l.folders), [[s.folder], [s.folder, later], [s.folder]], 'a window back to an earlier set of folders was not handed again');
  assert.ok(s.launches().every(l => l.argv.includes('--editor-window') && l.argv.includes('window-session-1')), 'a launch does not name its window: ' + JSON.stringify(s.launches().map(l => l.argv)));
  await e.extension.deactivate();
});

test('the extension contributes the debugger, the Testing view and the refactor command itself, and the debugger runs the launcher with --dap against the engine the studio named', async () => {
  const mine = await engineService();
  const s = setup([{ afterMs: 0, state: 'ready', url: mine, key: SECRET, workspace: 'proj' }]);
  const server = { command: 'java', args: ['-jar', 'jawata.jar', '--lsp'], env: { KEEP: '1' } };
  const e = editor({ settings: { 'jawataJava.server': server, 'jawataJava.studio': s.studio }, folders: [s.dir] });
  await e.extension.activate(e.context);
  assert.deepEqual(e.controllers, ['jawataJava'], 'one Testing controller');
  assert.ok(e.commandNames.includes('jawata.refactor'), 'the command the engine\'s code actions carry is registered');
  assert.equal(e.commandNames.filter(name => name === 'jawata.refactor').length, 1, 'the name jawata.refactor is registered exactly once: the extension adds no second registration');
  const refactor = e.commandHandlers.find(h => h.name === 'jawata.refactor');
  await refactor.handler({ id: 'r1', uri: 'file:///x.java', line: 1, column: 2, inputs: [] });
  const staged = e.requests.filter(r => r.method === 'jawata/refactor/stage');
  assert.equal(staged.length, 1, 'running jawata.refactor did not reach the extension\'s asking flow: ' + JSON.stringify(e.requests));
  assert.equal(staged[0].params.id, 'r1');
  assert.deepEqual(staged[0].params.inputs, {});
  assert.deepEqual(e.libraryDefault, [], 'the library default next was reached instead of the extension\'s middleware');
  assert.ok(e.debugFactories.jawata, 'the debugger type the package contributes has an adapter');
  const adapter = e.debugFactories.jawata.createDebugAdapterDescriptor({});
  assert.deepEqual(adapter.args, ['-jar', 'jawata.jar', '--dap']);
  assert.equal(adapter.options.env.JAWATA_URL, mine, 'the debugger goes to the studio\'s engine, as the language server does');
  assert.equal(adapter.options.env.KEEP, '1');
  await e.extension.deactivate();
});

test('without a handoffDir, or with no folder open, the language server gets the settings\' own environment and no folder is passed', async () => {
  const configured = await engineService();
  const server = { command: 'java', args: ['--lsp'], env: { JAWATA_URL: configured, JAWATA_KEY: 'k' } };
  const none = setup([{ afterMs: 0, state: 'ready', url: 'http://127.0.0.1:1', key: SECRET }], false);
  const a = editor({ settings: { 'jawataJava.server': server, 'jawataJava.studio': none.studio }, folders: [none.dir] });
  await a.extension.activate(a.context);
  assert.deepEqual({ url: a.clients[0].server.options.env.JAWATA_URL, key: a.clients[0].server.options.env.JAWATA_KEY }, { url: configured, key: 'k' });
  assert.deepEqual(none.launches(), [], 'the service answers, so nothing is started');
  await a.extension.deactivate();
  windowRegister().clear();
  const empty = setup([{ afterMs: 0, state: 'ready', url: 'http://127.0.0.1:1', key: SECRET }]);
  const b = editor({ settings: { 'jawataJava.server': server, 'jawataJava.studio': empty.studio }, folders: [] });
  await b.extension.activate(b.context);
  assert.equal(b.clients[0].server.options.env.JAWATA_URL, configured);
  assert.deepEqual(empty.launches(), []);
  await b.extension.deactivate();
});

test('a failed answer is a warning with the studio\'s message, and the language server starts with the settings\' environment', async () => {
  const configured = await engineService();
  const s = setup([{ afterMs: 0, state: 'failed', key: SECRET, message: `no resident for these folders (${SECRET})` }]);
  const server = { command: 'java', args: ['--lsp'], env: { JAWATA_URL: configured, JAWATA_KEY: 'k' } };
  const e = editor({ settings: { 'jawataJava.server': server, 'jawataJava.studio': s.studio }, folders: [s.dir] });
  await e.extension.activate(e.context);
  assert.equal(e.warnings.length, 1);
  assert.match(e.warnings[0], /no resident for these folders/);
  assert.ok(!JSON.stringify([e.log, e.warnings]).includes(SECRET));
  assert.equal(e.clients[0].server.options.env.JAWATA_URL, configured);
  await e.extension.deactivate();
});

// 28h S25 (D56 (b)): the deploy removes Red Hat's Java extension; where it is still installed, jawata Java says so in plain words and offers to uninstall it
const installedExtension = (id, displayName, extensionDependencies = []) => ({ id, packageJSON: { displayName, extensionDependencies } });
const withRedHat = () => [
  installedExtension('ms-python.python', 'Python'),
  installedExtension('vscjava.vscode-java-debug', 'Debugger for Java', ['redhat.java']),
  installedExtension('redhat.java', 'Language Support for Java(TM) by Red Hat'),
  installedExtension('vscjava.vscode-java-test', 'Test Runner for Java', ['redhat.java', 'vscjava.vscode-java-debug']),
];
const uninstalled = (e) => e.executed.filter(c => c[0] === 'workbench.extensions.uninstallExtension').map(c => c[1]);

async function activatedWith(installed, warningAnswer) {
  const configured = await engineService();
  const s = setup([{ afterMs: 0, state: 'ready', url: 'http://127.0.0.1:1', key: SECRET }], false);
  const e = editor({ settings: { 'jawataJava.server': { command: 'java', args: ['--lsp'], env: { JAWATA_URL: configured } }, 'jawataJava.studio': s.studio }, folders: [s.dir], installed, warningAnswer });
  await e.extension.activate(e.context);
  await new Promise(resolve => setTimeout(resolve, 50));
  return e;
}

test('Red Hat\'s Java extension still installed: one warning in plain words, naming it and the extensions that need it, with a button that uninstalls them, what needs it first', async () => {
  const e = await activatedWith(withRedHat(), (_m, buttons) => buttons[0]);
  const notices = e.warnings.filter(w => /redhat\.java/.test(w));
  assert.equal(notices.length, 1, e.warnings.join('\n'));
  assert.match(notices[0], /^Language Support for Java\(TM\) by Red Hat \(redhat\.java\) is still installed/);
  assert.match(notices[0], /Debugger for Java \(vscjava\.vscode-java-debug\)/);
  assert.match(notices[0], /Test Runner for Java \(vscjava\.vscode-java-test\)/);
  assert.deepEqual(e.warningButtons[e.warnings.indexOf(notices[0])], ['Uninstall']);
  assert.deepEqual(uninstalled(e), ['vscjava.vscode-java-test', 'vscjava.vscode-java-debug', 'redhat.java']);
  assert.ok(e.infos.some(i => /Reload/.test(i)), 'the person is told the window must be reloaded to finish');
  await e.extension.deactivate();
});

test('an extension pack that holds Red Hat\'s extension is uninstalled before it, as the studio\'s deploy does (architect finding 1, 28h C25)', async () => {
  const pack = { id: 'vscjava.vscode-java-pack', packageJSON: { displayName: 'Extension Pack for Java', extensionPack: ['redhat.java', 'vscjava.vscode-java-debug'] } };
  const e = await activatedWith([...withRedHat(), pack], (_m, buttons) => buttons[0]);
  const notice = e.warnings.find(w => /redhat\.java/.test(w));
  assert.match(notice, /Extension Pack for Java \(vscjava\.vscode-java-pack\)/);
  const order = uninstalled(e);
  assert.ok(order.indexOf('vscjava.vscode-java-pack') < order.indexOf('redhat.java'), order.join(', '));
  assert.ok(order.indexOf('vscjava.vscode-java-pack') < order.indexOf('vscjava.vscode-java-debug'), order.join(', '));
  await e.extension.deactivate();
});

test('the warning dismissed uninstalls nothing, and without Red Hat\'s extension there is no warning at all', async () => {
  const dismissed = await activatedWith(withRedHat(), () => undefined);
  assert.equal(dismissed.warnings.filter(w => /redhat\.java/.test(w)).length, 1);
  assert.deepEqual(uninstalled(dismissed), []);
  await dismissed.extension.deactivate();
  windowRegister().clear();
  const clean = await activatedWith([installedExtension('ms-python.python', 'Python')], (_m, buttons) => buttons[0]);
  assert.deepEqual(clean.warnings, []);
  assert.deepEqual(uninstalled(clean), []);
  await clean.extension.deactivate();
});
