// 28l S11 r2-D: the host owner of createScreensOwners answers the port calls adapterInstall and ideUpdate when their deps are given,
// and passes every other call to the host owner it was given. The owners module and the two modules it wires in are compiled with the
// package's TypeScript compiler into a fresh folder; the transport, the command runner and open are stand-ins that start nothing.
// The PATH of this test is an empty folder, so no agent program or npm is found by any command of the test.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const host = path.join(pkgRoot, 'src', 'host');
const ui = path.join(pkgRoot, 'src', 'ui');
const SOURCES = [
  path.join(ui, 'screensPage.ts'),
  path.join(host, 'screensArgKeys.ts'),
  path.join(host, 'screensTransport.ts'),
  path.join(host, 'screensAdapter.ts'),
  path.join(host, 'screensEngineClient.ts'),
  path.join(host, 'screensManagerClient.ts'),
  path.join(host, 'screensOwners.ts'),
  path.join(host, 'screensAdapterInstall.ts'),
  path.join(host, 'screensIdeUpdate.ts'),
];

const ORIGINAL_PATH = process.env.PATH;
const EMPTY_BIN = fs.mkdtempSync(path.join(os.tmpdir(), 'screensowners-bin-'));
process.env.PATH = EMPTY_BIN;

let outDir;
let owners;

// Lets the clients settle their asynchronous starts.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

// A stand-in transport: post answers the status and text the test sets; stream records what it is asked and returns a close
// that marks the stream closed.
function fakeTransport() {
  const t = {
    posts: [],
    streams: [],
    postStatus: 202,
    postText: '',
    post: async (url, headers, body) => {
      t.posts.push({ url, headers, body });
      return { status: t.postStatus, text: t.postText };
    },
    stream: async (url, headers, onFrame, onEnd) => {
      const rec = { url, headers, onFrame, onEnd, closed: false };
      t.streams.push(rec);
      return { close() { rec.closed = true; } };
    },
  };
  return t;
}

// Delivers the answer frame of the last post the engine made, as test (3) of screens-view-parts does.
function answerLastPost(t, result) {
  const req = JSON.parse(t.posts[t.posts.length - 1].body);
  t.streams[0].onFrame({ event: undefined, data: JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) });
}

// A stand-in command runner: records each command it is asked and starts nothing.
function fakeRunner(exitCode = 0, output = 'installed\n') {
  const r = {
    commands: [],
    run: async (command) => {
      r.commands.push(command);
      return { exitCode, output };
    },
  };
  return r;
}

// A stand-in host owner: records each call, callNow and subscribe it is asked, and answers its own values.
function fakeHost() {
  const h = {
    calls: [],
    callNows: [],
    subscribes: [],
    async call(name, args) {
      h.calls.push({ name, args });
      return `host:${name}`;
    },
    callNow(name, args) {
      h.callNows.push({ name, args });
      return `hostNow:${name}`;
    },
    subscribe(event, handler) {
      h.subscribes.push({ event, handler });
      return () => {};
    },
  };
  return h;
}

const LIST = [{ id: 'codex', label: 'Codex', ready: false, install: 'npm install -g codex-acp' }];

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensowners-install-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, ...SOURCES,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  owners = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensOwners.js')).href);
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(EMPTY_BIN, { recursive: true, force: true });
  process.env.PATH = ORIGINAL_PATH;
});

const ENGINE_OK = { studioOutcome: Promise.resolve({ engine: { url: 'http://e', key: 'K' }, why: '' }), handoffDir: () => undefined, readFile: async () => undefined, connectionId: 'c1' };

test('(a) adapterInstall with a runner posts one conversationBrains call and runs the brain\'s install text once', async () => {
  const t = fakeTransport();
  const runner = fakeRunner(0, 'installed\n');
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: t, commandRunner: runner });
  try {
    const answer = o.host.call('adapterInstall', ['codex']);
    await tick();
    assert.equal(t.posts.length, 1, 'one conversationBrains call is posted');
    const req = JSON.parse(t.posts[0].body);
    assert.equal(req.method, 'conversationBrains', 'the posted call is conversationBrains');
    answerLastPost(t, LIST);
    const result = await answer;
    assert.deepEqual(runner.commands, ['npm install -g codex-acp'], 'the runner is asked for the install text exactly once');
    assert.equal(result.ok, true, 'the answer says ok');
    assert.equal(result.brain, 'codex', 'the answer names the brain');
  } finally {
    o.dispose();
  }
});

test('(b) adapterInstall with a brain the engine list does not hold rejects naming the brain, and the runner is not called', async () => {
  const t = fakeTransport();
  const runner = fakeRunner();
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: t, commandRunner: runner });
  try {
    const answer = o.host.call('adapterInstall', ['nope']);
    await tick();
    answerLastPost(t, LIST);
    await assert.rejects(answer, (err) => {
      assert.ok(String(err.message).includes('nope'), 'the message names the brain');
      return true;
    });
    assert.deepEqual(runner.commands, [], 'the runner is not called');
  } finally {
    o.dispose();
  }
});

test('(c) adapterInstall with a non-string argument rejects with the brain must be a string, posts nothing, and does not call the runner', async () => {
  const t = fakeTransport();
  const runner = fakeRunner();
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: t, commandRunner: runner });
  try {
    await assert.rejects(o.host.call('adapterInstall', [5]), (err) => {
      assert.equal(err.message, 'adapterInstall: the brain must be a string');
      return true;
    });
    await tick();
    assert.equal(t.posts.length, 0, 'nothing is posted');
    assert.deepEqual(runner.commands, [], 'the runner is not called');
  } finally {
    o.dispose();
  }
});

test('(d) adapterInstall with an engine that has no address rejects naming the brain and containing no studio is running', async () => {
  const t = fakeTransport();
  const runner = fakeRunner();
  const o = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ why: 'no studio is running' }),
    handoffDir: () => undefined,
    readFile: async () => undefined,
    connectionId: 'c1',
    transport: t,
    commandRunner: runner,
  });
  try {
    await assert.rejects(o.host.call('adapterInstall', ['codex']), (err) => {
      const message = String(err.message);
      assert.ok(message.includes('codex'), 'the message names the brain');
      assert.ok(message.includes('no studio is running'), 'the message contains no studio is running');
      return true;
    });
    assert.deepEqual(runner.commands, [], 'the runner is not called');
  } finally {
    o.dispose();
  }
});

test('(e) ideUpdate with open given opens the page its page() answers once and answers opened true and the url', async () => {
  const opened = [];
  const o = owners.createScreensOwners({
    ...ENGINE_OK,
    transport: fakeTransport(),
    ideUpdate: {
      page: () => 'https://ide.test/download',
      open: async (url) => {
        opened.push(url);
        return true;
      },
    },
  });
  try {
    const result = await o.host.call('ideUpdate', []);
    assert.deepEqual(opened, ['https://ide.test/download'], 'open is given the page once');
    assert.deepEqual(result, { opened: true, url: 'https://ide.test/download' }, 'the answer says opened and the url');
  } finally {
    o.dispose();
  }
});

test('(f) version, callNow and subscribe still reach the host owner given in deps.host when the two deps are given', async () => {
  const h = fakeHost();
  const o = owners.createScreensOwners({
    ...ENGINE_OK,
    transport: fakeTransport(),
    host: h,
    commandRunner: fakeRunner(),
    ideUpdate: { page: () => 'https://ide.test/download', open: async () => true },
  });
  try {
    assert.equal(await o.host.call('version', []), 'host:version', 'the host owner answers version');
    assert.equal(h.calls.length, 1, 'the host owner was asked version once');
    assert.equal(h.calls[0].name, 'version', 'the host owner was asked version');
    assert.equal(o.host.callNow('seatsView', []), 'hostNow:seatsView', 'callNow reaches the host owner');
    assert.equal(h.callNows.length, 1, 'the host owner was asked callNow once');
    const unsubscribe = o.host.subscribe('evt', () => {});
    assert.equal(typeof unsubscribe, 'function', 'subscribe returns an unsubscribe');
    assert.equal(h.subscribes.length, 1, 'the host owner was asked subscribe once');
    assert.equal(h.subscribes[0].event, 'evt', 'the host owner was asked for the event');
  } finally {
    o.dispose();
  }
});

test('(g) with neither dep given, adapterInstall and ideUpdate still go to the wrapped host owner', async () => {
  const h = fakeHost();
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: fakeTransport(), host: h });
  try {
    assert.equal(await o.host.call('adapterInstall', ['codex']), 'host:adapterInstall', 'adapterInstall goes to the host owner');
    assert.equal(await o.host.call('ideUpdate', []), 'host:ideUpdate', 'ideUpdate goes to the host owner');
    assert.deepEqual(h.calls.map((c) => c.name), ['adapterInstall', 'ideUpdate'], 'the host owner was asked both calls');
  } finally {
    o.dispose();
  }
});

test('(h) the PATH of this test is an empty folder: none of the agent programs or npm is found in it', () => {
  assert.equal(process.env.PATH, EMPTY_BIN, 'PATH is the empty folder made for the test');
  assert.deepEqual(fs.readdirSync(EMPTY_BIN), [], 'the folder holds no file');
  for (const name of ['cursor-agent', 'agent', 'claude', 'agy', 'copilot', 'codex', 'gemini', 'npm']) {
    assert.equal(fs.existsSync(path.join(EMPTY_BIN, name)), false, `${name} is not in the folder`);
  }
});
