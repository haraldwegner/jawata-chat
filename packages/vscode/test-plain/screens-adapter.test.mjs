// The extension host's adapter of ScreensPort (src/host/screensAdapter.ts) on its own: no vscode host, no studio-screens. The file is
// compiled alone with the package's TypeScript compiler into a fresh folder, the compiled module is imported, and the owners are stubs.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PORT_CALLS, PORT_EVENTS } from '@jawata/screens-port';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const adapterSource = path.join(pkgRoot, 'src', 'host', 'screensAdapter.ts');

let adapterModule;
let outDir;

// A stub owner: records every call it receives and answers { from, name }; records every subscription it receives.
function makeStub(owner) {
  const stub = {
    owner,
    seen: [],
    subscribed: [],
    unsubscribe: () => {},
    call(name, args) {
      stub.seen.push({ owner, name, args });
      return Promise.resolve({ from: owner, name });
    },
    subscribe(event, handler) {
      stub.subscribed.push({ event, handler });
      return stub.unsubscribe;
    },
  };
  return stub;
}

// The host stub also answers the at-once calls, at once and not as a promise.
function makeHostStub() {
  const stub = makeStub('host');
  stub.callNow = (name, args) => {
    stub.seen.push({ owner: 'host', name, args });
    return { from: 'host', name };
  };
  return stub;
}

function freshStubs() {
  return { engine: makeStub('engine'), manager: makeStub('manager'), host: makeHostStub() };
}

function build(stubs) {
  return adapterModule.createScreensAdapter({ calls: PORT_CALLS, events: PORT_EVENTS }, stubs);
}

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensadapter-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, adapterSource,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  adapterModule = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensAdapter.js')).href);
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

describe('screensAdapter', () => {
  it('each of the 68 names of PORT_CALLS reaches its owner once with its args and returns that owner answer', async () => {
    const names = Object.keys(PORT_CALLS);
    assert.equal(names.length, 68);
    const stubs = freshStubs();
    const adapter = build(stubs);
    const everySeen = () => [stubs.engine, stubs.manager, stubs.host].flatMap((s) => s.seen);
    for (const name of names) {
      const entry = PORT_CALLS[name];
      const result = adapter.port[name]('a1', 2);
      if (entry.kind === 'promise') {
        assert.ok(result instanceof Promise, `${name} should return a promise`);
        assert.deepEqual(await result, { from: entry.owner, name });
      } else {
        assert.equal(result instanceof Promise, false, `${name} should answer at once`);
        assert.deepEqual(result, { from: entry.owner, name });
      }
      const hits = everySeen().filter((c) => c.name === name);
      assert.equal(hits.length, 1, `${name} reached ${hits.length} owners`);
      assert.equal(hits[0].owner, entry.owner, `${name} reached ${hits[0].owner}, not ${entry.owner}`);
      assert.deepEqual(hits[0].args, ['a1', 2]);
    }
    assert.equal(stubs.manager.seen.length, 44);
    assert.equal(stubs.engine.seen.length, 13);
    assert.equal(stubs.host.seen.length, 11);
  });

  it('resolutionStatus and engineVersions answer the manager list, and the engine sees neither call', async () => {
    const stubs = freshStubs();
    const list = [{ workspace: 'w1', marker: 'studio-list' }];
    stubs.manager.call = (name, args) => {
      stubs.manager.seen.push({ owner: 'manager', name, args });
      return Promise.resolve(list);
    };
    stubs.engine.call = (name, args) => {
      stubs.engine.seen.push({ owner: 'engine', name, args });
      return Promise.resolve({ marker: 'engine-object' });
    };
    const adapter = build(stubs);
    assert.deepEqual(await adapter.port.resolutionStatus(), list);
    assert.deepEqual(await adapter.port.engineVersions(), list);
    const engineNames = stubs.engine.seen.map((c) => c.name);
    assert.equal(engineNames.includes('resolutionStatus'), false);
    assert.equal(engineNames.includes('engineVersions'), false);
  });

  it('fieldSetSilence reaches the engine once with the silenced flag only and the manager sees no call', async () => {
    const stubs = freshStubs();
    const adapter = build(stubs);
    await adapter.port.fieldSetSilence(true);
    const engineCalls = stubs.engine.seen.filter((c) => c.name === 'fieldSetSilence');
    assert.equal(engineCalls.length, 1);
    assert.deepEqual(engineCalls[0].args, [true]);
    assert.equal(stubs.manager.seen.filter((c) => c.name === 'fieldSetSilence').length, 0);
  });

  it('the adapter has no call of its own: its keys are the keys of PORT_CALLS, it serves 68 calls, and its source names no owner', () => {
    const adapter = build(freshStubs());
    assert.deepEqual(Object.keys(adapter.port).sort(), Object.keys(PORT_CALLS).sort());
    assert.equal(adapter.servedCalls.length, 68);
    const source = fs.readFileSync(adapterSource, 'utf8');
    assert.equal(/owner\s*:\s*['"]/.test(source), false);
  });

  it('jawata://quit-requested is not served and not stubbed', async () => {
    const stubs = freshStubs();
    const adapter = build(stubs);
    const others = Object.keys(PORT_EVENTS).filter((e) => e !== 'jawata://quit-requested').sort();
    assert.deepEqual([...adapter.servedEvents].sort(), others);
    assert.equal(adapter.servedEvents.includes('jawata://quit-requested'), false);
    const handler = () => {};
    await assert.rejects(() => adapter.on('jawata://quit-requested', handler), /is not served/);
    assert.equal(stubs.engine.subscribed.length + stubs.manager.subscribed.length + stubs.host.subscribed.length, 0);
    const unsub = await adapter.on('jawata://settings-changed', handler);
    assert.equal(stubs.manager.subscribed.length, 1);
    assert.equal(stubs.manager.subscribed[0].event, 'jawata://settings-changed');
    assert.equal(stubs.manager.subscribed[0].handler, handler);
    assert.equal(unsub, stubs.manager.unsubscribe);
  });
});
