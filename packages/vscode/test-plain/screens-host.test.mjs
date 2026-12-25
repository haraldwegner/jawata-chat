// The screens host owner (src/host/screensHost.ts) on its own: no vscode host. The file is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported and driven with injected stand-ins.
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

let screensHost;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshost-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'screensHost.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  screensHost = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensHost.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** Stand-in dialogs: each records the options it was shown and answers the given result. */
function dialogs({ open, save } = {}) {
  const shown = { open: [], save: [] };
  return {
    shown,
    open: async (options) => { shown.open.push(options); return open; },
    save: async (options) => { shown.save.push(options); return save; },
  };
}

function owner(d, extra = {}) {
  return screensHost.createScreensHost({ dialogs: d, version: '1.2.3', editorTheme: () => null, ...extra });
}

describe('screens host owner', () => {
  it('(1) openDialog hands its options to the dialog and answers the first path as a string; cancel or no path answers null', async () => {
    const d = dialogs({ open: ['/a/b.md', '/c.md'] });
    const opts = { title: 'Open', extensions: ['md'] };
    assert.equal(await owner(d).call('openDialog', [opts]), '/a/b.md');
    assert.deepEqual(d.shown.open[0], opts);
    assert.equal(await owner(dialogs({ open: undefined })).call('openDialog', [opts]), null);
    assert.equal(await owner(dialogs({ open: [] })).call('openDialog', [opts]), null);
  });

  it('(2) saveDialog hands its options to the dialog and answers the chosen path; a cancel answers null', async () => {
    const d = dialogs({ save: '/out/plan.md' });
    const opts = { name: 'plan.md', title: 'Save' };
    assert.equal(await owner(d).call('saveDialog', [opts]), '/out/plan.md');
    assert.deepEqual(d.shown.save[0], opts);
    assert.equal(await owner(dialogs({ save: undefined })).call('saveDialog', [opts]), null);
  });

  it('saveDialog answers null when the dialog answers an empty path', async () => {
    const opts = { name: 'plan.md', title: 'Save' };
    assert.equal(await owner(dialogs({ save: '' })).call('saveDialog', [opts]), null);
  });

  it('(3) version answers the version string it was given', async () => {
    assert.equal(await owner(dialogs()).call('version', []), '1.2.3');
  });

  it('(4) editorTheme answers what the handed-in function returns, including null', async () => {
    assert.equal(await owner(dialogs(), { editorTheme: () => null }).call('editorTheme', []), null);
    assert.deepEqual(await owner(dialogs(), { editorTheme: () => ({ mode: 'dark' }) }).call('editorTheme', []), { mode: 'dark' });
  });

  it('(5) openFolders shows the dialog as a directory chooser, many only when multiple is true, and answers the paths or null', async () => {
    const d = dialogs({ open: ['/x', '/y'] });
    assert.deepEqual(await owner(d).call('openFolders', [{ multiple: true }]), ['/x', '/y']);
    assert.equal(d.shown.open[0].directory, true);
    assert.equal(d.shown.open[0].multiple, true);
    const single = dialogs({ open: ['/x'] });
    await owner(single).call('openFolders', [{}]);
    assert.equal(single.shown.open[0].directory, true);
    assert.notEqual(single.shown.open[0].multiple, true);
    assert.equal(await owner(dialogs({ open: undefined })).call('openFolders', [{}]), null);
  });

  it('(6) setAutostartOnBoot rejects with the not-applicable message', async () => {
    await assert.rejects(owner(dialogs()).call('setAutostartOnBoot', [true]), { message: 'setAutostartOnBoot: not applicable in this host' });
  });

  it('(7) getQuitPromptContext rejects with the not-applicable message', async () => {
    await assert.rejects(owner(dialogs()).call('getQuitPromptContext', []), { message: 'getQuitPromptContext: not applicable in this host' });
  });

  it('(8) performQuitAction rejects with the not-applicable message', async () => {
    await assert.rejects(owner(dialogs()).call('performQuitAction', ['quit']), { message: 'performQuitAction: not applicable in this host' });
  });

  it('(9) startupProblem answers null', async () => {
    assert.equal(await owner(dialogs()).call('startupProblem', []), null);
  });
});
