// 28l S11b T-B: the studioInstall owner downloads the studio's build, writes the jawataChat.studio setting with --background once,
// and answers what it installed; the host owner of createScreensOwners routes the call to it when its dep is given; and a setting the
// owner writes is found by the studio start (a step test against the built studio-start package, with stand-in ports that start nothing).
// The owners module and the modules it wires in are compiled with the package's TypeScript compiler into a fresh folder; the download,
// the read and the write are stand-ins, and the PATH of this test is an empty folder, so no agent program or npm is found by any command.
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
  path.join(host, 'screensStudioInstall.ts'),
];

const ORIGINAL_PATH = process.env.PATH;
const EMPTY_BIN = fs.mkdtempSync(path.join(os.tmpdir(), 'screensowners-studio-bin-'));
process.env.PATH = EMPTY_BIN;

let outDir;
let owners;
let install;
let studioStart;

// A stand-in transport that answers nothing: the studioInstall call makes no HTTP request.
function fakeTransport() {
  return {
    post: async () => ({ status: 202, text: '' }),
    stream: async () => ({ close() {} }),
  };
}

// Stand-in download, read and write: the write keeps the setting it is given in `written`.
function fakeDeps({ download, read = async () => undefined, write } = {}) {
  const written = [];
  const deps = {
    download: download ?? (async () => ({ command: '/stand-in/studio', args: ['serve'] })),
    read,
    write: write ?? (async (setting) => { written.push(setting); }),
  };
  return { deps, written };
}

// A stand-in host owner: records each call it is asked and answers its own value.
function fakeHost() {
  const h = {
    calls: [],
    async call(name) {
      h.calls.push(name);
      return `host:${name}`;
    },
    callNow(name) {
      return `hostNow:${name}`;
    },
    subscribe() {
      return () => {};
    },
  };
  return h;
}

const ENGINE_OK = { studioOutcome: Promise.resolve({ engine: { url: 'http://e', key: 'K' }, why: '' }), handoffDir: () => undefined, readFile: async () => undefined, connectionId: 'c1' };

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensowners-studio-install-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, ...SOURCES,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  owners = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensOwners.js')).href);
  install = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensStudioInstall.js')).href);
  studioStart = await import(pathToFileURL(path.join(repoRoot, 'packages', 'studio-start', 'dist', 'index.js')).href);
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.rmSync(EMPTY_BIN, { recursive: true, force: true });
  process.env.PATH = ORIGINAL_PATH;
});

test('the call writes the downloaded command and its args plus --background once, and answers installed true with them', async () => {
  const { deps, written } = fakeDeps();
  const answer = await install.createStudioInstall(deps)();
  assert.deepStrictEqual(written, [{ command: '/stand-in/studio', args: ['serve', '--background'] }], 'the setting written');
  assert.deepStrictEqual(answer, { installed: true, command: '/stand-in/studio', args: ['serve', '--background'] }, 'the answer');
});

test('args that already hold --background get no second one', async () => {
  const { deps, written } = fakeDeps({ download: async () => ({ command: '/stand-in/studio', args: ['serve', '--background'] }) });
  await install.createStudioInstall(deps)();
  assert.deepStrictEqual(written[0].args, ['serve', '--background'], 'one --background');
});

test('an existing handoffDir is kept, and a setting with none gets none', async () => {
  const kept = fakeDeps({ read: async () => ({ command: 'old', args: ['x'], handoffDir: '/handoff' }) });
  await install.createStudioInstall(kept.deps)();
  assert.equal(kept.written[0].handoffDir, '/handoff', 'the handoffDir of the old setting is kept');

  const none = fakeDeps({ read: async () => ({ command: 'old', args: ['x'] }) });
  await install.createStudioInstall(none.deps)();
  assert.equal('handoffDir' in none.written[0], false, 'no handoffDir is written');
});

test('a download that rejects answers an error that starts with the download message, and writes nothing', async () => {
  const { deps, written } = fakeDeps({ download: async () => { throw new Error('net down'); } });
  await assert.rejects(install.createStudioInstall(deps)(), (err) => {
    assert.ok(err.message.startsWith('studioInstall: the studio build could not be downloaded:'), err.message);
    assert.ok(err.message.includes('net down'), err.message);
    return true;
  });
  assert.deepStrictEqual(written, [], 'nothing is written');
});

test('a write that rejects answers an error that starts with the write message', async () => {
  const { deps } = fakeDeps({ write: async () => { throw new Error('disk full'); } });
  await assert.rejects(install.createStudioInstall(deps)(), (err) => {
    assert.ok(err.message.startsWith('studioInstall: the setting could not be written:'), err.message);
    return true;
  });
});

test('an owner built with the unwired download rejects with the named refusal and writes nothing', async () => {
  let writes = 0;
  const owner = install.createStudioInstall({
    download: install.unwiredStudioDownload,
    read: async () => undefined,
    write: async () => { writes += 1; },
  });
  await assert.rejects(owner(), {
    message: 'studioInstall: the studio build could not be downloaded: the studio download is not wired in this host yet',
  });
  assert.equal(writes, 0, 'the setting is never written');
});

test('STUDIO_DOWNLOAD_NOT_WIRED is the exact text of the refusal', () => {
  assert.equal(install.STUDIO_DOWNLOAD_NOT_WIRED, 'the studio download is not wired in this host yet');
});

test('studioInstall with its dep given answers what the owner answers and asks the wrapped host owner nothing', async () => {
  const h = fakeHost();
  const { deps } = fakeDeps();
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: fakeTransport(), host: h, studioInstall: deps });
  try {
    const answer = await o.host.call('studioInstall', []);
    assert.deepStrictEqual(answer, { installed: true, command: '/stand-in/studio', args: ['serve', '--background'] });
    assert.deepStrictEqual(h.calls, [], 'the host owner is asked nothing');
  } finally {
    o.dispose();
  }
});

test('studioInstall with its dep absent goes to the wrapped host owner once and answers what it answers', async () => {
  const h = fakeHost();
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: fakeTransport(), host: h });
  try {
    assert.equal(await o.host.call('studioInstall', []), 'host:studioInstall');
    assert.deepStrictEqual(h.calls, ['studioInstall'], 'the host owner was asked studioInstall once');
  } finally {
    o.dispose();
  }
});

test('the studio start finds the setting the owner wrote; with no setting it answers no-studio-setting (control)', async () => {
  let stored;
  const { deps } = fakeDeps({ write: async (setting) => { stored = setting; } });
  const o = owners.createScreensOwners({ ...ENGINE_OK, transport: fakeTransport(), studioInstall: deps });
  try {
    await o.host.call('studioInstall', []);
  } finally {
    o.dispose();
  }

  let started = null;
  let up = false;
  const ports = {
    probe: async () => up,
    start: async (command, args) => {
      started = { command, args: [...args] };
      up = true;
    },
    now: () => Date.now(),
    sleep: async () => {},
    whileWaiting: (text, job) => job(),
    readFile: async () => undefined,
    say: () => {},
  };
  const found = await new studioStart.StudioStart(ports, new Map()).ensure('http://127.0.0.1:1', stored, [], {});
  assert.notEqual(found.kind, 'no-studio-setting', found.why);
  assert.deepStrictEqual(started, { command: '/stand-in/studio', args: ['serve', '--background'] }, 'the stand-in start was called with the setting');

  // The control has ports of its own that never answer, so the address is not already up: only the missing setting can decide.
  let controlStarted = null;
  const controlPorts = { ...ports, probe: async () => false, start: async (command, args) => { controlStarted = { command, args }; } };
  const control = await new studioStart.StudioStart(controlPorts, new Map())
    .ensure('http://127.0.0.1:1', undefined, [], {});
  assert.equal(control.kind, 'no-studio-setting', control.why);
  assert.equal(controlStarted, null, 'start is never called without a setting');
});

test('the PATH of this test is an empty folder: none of the agent programs or npm is found in it', () => {
  assert.equal(process.env.PATH, EMPTY_BIN, 'PATH is the empty folder made for the test');
  assert.deepStrictEqual(fs.readdirSync(EMPTY_BIN), [], 'the folder holds no file');
  for (const name of ['cursor-agent', 'agent', 'claude', 'agy', 'copilot', 'codex', 'gemini', 'npm']) {
    assert.equal(fs.existsSync(path.join(EMPTY_BIN, name)), false, `${name} is not in the folder`);
  }
});
