// CompletionSwitchesState (src/host/CompletionSwitchesState.ts) on its own: no vscode host. The file is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported.
import { before, after, describe, it } from 'node:test';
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

let mod;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'completionswitches-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'CompletionSwitchesState.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'CompletionSwitchesState.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const KEY = 'jawataChat.completionSwitches';

/** A Map-backed window storage; `failWith` makes update() return a rejected promise. */
function windowState(initial = {}, failWith) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get(key) { return map.get(key); },
    update(key, value) {
      if (failWith !== undefined) { return Promise.reject(failWith); }
      map.set(key, value);
      return Promise.resolve();
    },
  };
}

describe('CompletionSwitchesState', () => {
  it('loads undefined before anything was saved', () => {
    const s = new mod.CompletionSwitchesState(windowState(), () => assert.fail('onError must not be called'));
    assert.equal(s.load(), undefined);
  });

  it('a saved {list: false, model: false} is loaded back from the same window state, under the window key', async () => {
    const state = windowState();
    const s = new mod.CompletionSwitchesState(state, () => assert.fail('onError must not be called on success'));
    s.save({ list: false, model: false });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(state.map.get(KEY), { list: false, model: false });
    assert.deepEqual(new mod.CompletionSwitchesState(state, () => {}).load(), { list: false, model: false });
  });

  it('a second window state holds nothing of what the first one saved', async () => {
    const first = windowState();
    new mod.CompletionSwitchesState(first, () => {}).save({ list: false, model: true });
    await new Promise(resolve => setTimeout(resolve, 0));
    const second = windowState();
    assert.equal(new mod.CompletionSwitchesState(second, () => {}).load(), undefined);
  });

  it('a rejecting update is reported through onError once, and save throws nothing', async () => {
    const errors = [];
    const failure = new Error('disk full');
    const s = new mod.CompletionSwitchesState(windowState({}, failure), (message, error) => errors.push([message, error]));
    assert.doesNotThrow(() => s.save({ list: true, model: false }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(errors.length, 1);
    assert.equal(errors[0][1], failure);
  });
});
