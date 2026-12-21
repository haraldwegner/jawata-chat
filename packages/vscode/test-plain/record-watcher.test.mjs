// The record watcher (src/host/recordWatcher.ts) on its own: no vscode host. The file is compiled alone with the package's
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

let watcherMod;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recordwatcher-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'recordWatcher.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  watcherMod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'recordWatcher.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** Stand-ins: watch records each file it is asked for and hands back a disposable that counts its disposals. */
function standIns() {
  const watched = [];
  let changedCalls = 0;
  const deps = {
    watch(file, onChange) {
      const entry = { file, onChange, disposed: 0 };
      watched.push(entry);
      return { dispose() { entry.disposed++; } };
    },
    changed() { changedCalls++; },
  };
  return { deps, watched, changedCount: () => changedCalls };
}

describe('record watcher', () => {
  it("follow('/p/plans') watches '/p/plans/project-control.json'", () => {
    const { deps, watched } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans');
    assert.deepEqual(watched.map(e => e.file), ['/p/plans/project-control.json']);
  });

  it('a change event calls changed once', () => {
    const { deps, watched, changedCount } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans');
    watched[0].onChange();
    assert.equal(changedCount(), 1);
  });

  it('follow of another folder disposes the first watcher and watches the new file', () => {
    const { deps, watched } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans');
    w.follow('/q/plans');
    assert.equal(watched[0].disposed, 1);
    assert.deepEqual(watched.map(e => e.file), ['/p/plans/project-control.json', '/q/plans/project-control.json']);
  });

  it('follow of the same folder twice watches once', () => {
    const { deps, watched } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans');
    w.follow('/p/plans');
    assert.equal(watched.length, 1);
    assert.equal(watched[0].disposed, 0);
  });

  it('follow(null) disposes the held watcher and watches nothing', () => {
    const { deps, watched } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans');
    w.follow(null);
    assert.equal(watched[0].disposed, 1);
    assert.equal(watched.length, 1);
  });

  it('dispose() disposes the held watcher', () => {
    const { deps, watched } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans');
    w.dispose();
    assert.equal(watched[0].disposed, 1);
  });

  it('a trailing slash on the folder gives the same file', () => {
    const { deps, watched } = standIns();
    const w = watcherMod.createRecordWatcher(deps);
    w.follow('/p/plans/');
    assert.deepEqual(watched.map(e => e.file), ['/p/plans/project-control.json']);
  });
});
