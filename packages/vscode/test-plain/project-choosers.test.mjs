// The project page's two choosers (src/host/projectChoosers.ts) on their own: no vscode host. The file is compiled alone with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported.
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

let choosers;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'projchoosers-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'projectChoosers.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  choosers = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'projectChoosers.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** A dialog that answers the given result and records every options object it was shown with. */
function dialogs(result) {
  const shown = [];
  return {
    shown,
    showOpenDialog: async (options) => { shown.push(options); return result; },
  };
}

describe('choosePlansFolder', () => {
  it('shows the dialog for folders only, one folder at a time', async () => {
    const d = dialogs([{ fsPath: '/plans' }]);
    const launches = [];
    await choosers.createProjectChoosers(d, folder => launches.push(folder)).choosePlansFolder();
    assert.equal(d.shown.length, 1);
    assert.equal(d.shown[0].canSelectFolders, true);
    assert.equal(d.shown[0].canSelectFiles, false);
    assert.equal(d.shown[0].canSelectMany, false);
  });

  it('calls the name dep once with the chosen folder and answers what it answered (a named folder)', async () => {
    const named = [];
    const answer = { path: '/plans', refusal: null };
    const result = await choosers.createProjectChoosers(dialogs([{ fsPath: '/plans' }]), folder => { named.push(folder); return answer; }).choosePlansFolder();
    assert.deepEqual(named, ['/plans']);
    assert.deepEqual(result, { path: '/plans', refusal: null });
  });

  it('answers the refusal the name dep answered, unchanged', async () => {
    const result = await choosers.createProjectChoosers(dialogs([{ fsPath: '/plans' }]), folder => ({ path: folder, refusal: 'x' })).choosePlansFolder();
    assert.deepEqual(result, { path: '/plans', refusal: 'x' });
  });

  it('a cancelled dialog (undefined, and an empty list) resolves null and calls the name dep zero times', async () => {
    for (const cancelled of [undefined, []]) {
      const named = [];
      const result = await choosers.createProjectChoosers(dialogs(cancelled), folder => { named.push(folder); return { path: folder, refusal: null }; }).choosePlansFolder();
      assert.equal(result, null);
      assert.deepEqual(named, []);
    }
  });
});

describe('chooseFile', () => {
  it("shows the dialog for files only, with the title 'T'", async () => {
    const d = dialogs([{ fsPath: '/x.md' }]);
    await choosers.createProjectChoosers(d, () => undefined).chooseFile('T');
    assert.equal(d.shown[0].canSelectFiles, true);
    assert.equal(d.shown[0].canSelectFolders, false);
    assert.equal(d.shown[0].title, 'T');
  });

  it('resolves with the first path chosen', async () => {
    const result = await choosers.createProjectChoosers(dialogs([{ fsPath: '/x.md' }, { fsPath: '/y.md' }]), () => undefined).chooseFile('T');
    assert.equal(result, '/x.md');
  });

  it('resolves null when cancelled', async () => {
    assert.equal(await choosers.createProjectChoosers(dialogs(undefined), () => undefined).chooseFile('T'), null);
  });
});
