// ChosenModeState (src/host/ChosenModeState.ts) on its own: no vscode host. The file is compiled alone with the package's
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
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chosenmode-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'ChosenModeState.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'ChosenModeState.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const KEY = 'jawataChat.chosenMode';

/** A Map-backed state; `failWith` makes update() return a rejected promise. */
function fakeState(initial = {}, failWith) {
  const map = new Map(Object.entries(initial));
  const calls = [];
  return {
    map,
    calls,
    get(key) { return map.get(key); },
    update(key, value) {
      calls.push([key, value]);
      if (failWith !== undefined) { return Promise.reject(failWith); }
      map.set(key, value);
      return Promise.resolve();
    },
  };
}

describe('ChosenModeState.load', () => {
  it('loads undefined when nothing is kept', () => {
    const s = new mod.ChosenModeState(fakeState(), () => assert.fail('onError must not be called'));
    assert.equal(s.load(), undefined);
  });

  it('loads team when team is kept', () => {
    const s = new mod.ChosenModeState(fakeState({ [KEY]: 'team' }), () => {});
    assert.equal(s.load(), 'team');
  });

  it('loads single when single is kept', () => {
    const s = new mod.ChosenModeState(fakeState({ [KEY]: 'single' }), () => {});
    assert.equal(s.load(), 'single');
  });

  it('loads undefined for any other kept value: both, empty text, a number or null', () => {
    for (const other of ['both', '', 42, null]) {
      const s = new mod.ChosenModeState(fakeState({ [KEY]: other }), () => {});
      assert.equal(s.load(), undefined, `kept ${JSON.stringify(other)}`);
    }
  });
});

describe('ChosenModeState.save', () => {
  it('save team calls update once with the key and team, and a following load answers team', () => {
    const state = fakeState();
    const s = new mod.ChosenModeState(state, () => assert.fail('onError must not be called on success'));
    s.save('team');
    assert.deepEqual(state.calls, [[KEY, 'team']]);
    assert.equal(s.load(), 'team');
  });

  it('save single calls update once with the key and single, and a following load answers single', () => {
    const state = fakeState();
    const s = new mod.ChosenModeState(state, () => assert.fail('onError must not be called on success'));
    s.save('single');
    assert.deepEqual(state.calls, [[KEY, 'single']]);
    assert.equal(s.load(), 'single');
  });

  it('a rejecting update calls onError once with a message naming the chosen mode, and save throws nothing and returns nothing', async () => {
    const errors = [];
    const failure = new Error('disk full');
    const s = new mod.ChosenModeState(fakeState({}, failure), (message, error) => errors.push([message, error]));
    let returned;
    assert.doesNotThrow(() => { returned = s.save('team'); });
    assert.equal(returned, undefined);
    // let the rejection settle
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(errors.length, 1);
    assert.match(errors[0][0], /chosen mode/);
    assert.equal(errors[0][1], failure);
  });

  it('onError is not called when the write succeeds', async () => {
    let called = 0;
    const s = new mod.ChosenModeState(fakeState(), () => { called += 1; });
    s.save('single');
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(called, 0);
  });
});
