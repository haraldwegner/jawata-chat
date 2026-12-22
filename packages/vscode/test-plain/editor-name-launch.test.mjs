// The studio's launch with the name of the editor window (src/studio.ts) on its own: no vscode host. The file is compiled alone with the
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

let studio;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'editorname-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'studio.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--types', 'node', '--typeRoots', path.join(repoRoot, 'node_modules', '@types'),
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  studio = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'studio.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** Ports whose clock only moves when the code sleeps, whose probe always answers, and that record every start. */
function ports(overrides = {}) {
  let t = 0;
  const made = {
    started: [],
    probe: async () => true,
    start: async (command, args) => { made.started.push([command, args]); },
    now: () => t,
    sleep: async (ms) => { t += ms; await new Promise(resolve => setImmediate(resolve)); },
    whileWaiting: (_text, job) => job(),
    readFile: async () => undefined,
    say: () => undefined,
    ...overrides,
  };
  return made;
}

describe('launchArguments with the editor name', () => {
  it('T1 a name given by the window is handed as --editor-name followed by that name', () => {
    const derived = studio.editorNameOf('my-project', undefined);
    const args = studio.launchArguments(['--a'], ['/f'], 'w', undefined, derived);
    const at = args.indexOf('--editor-name');
    assert.notEqual(at, -1);
    assert.equal(args[at + 1], 'my-project');
  });

  it('T2 with no name, the workspace file name without .code-workspace is handed as --editor-name', () => {
    const derived = studio.editorNameOf(undefined, '/a/b/proj.code-workspace');
    const args = studio.launchArguments(['--a'], ['/f'], 'w', undefined, derived);
    const at = args.indexOf('--editor-name');
    assert.notEqual(at, -1);
    assert.equal(args[at + 1], 'proj');
  });

  it('T3 with neither a name nor a workspace file the list holds no --editor-name', () => {
    const derived = studio.editorNameOf(undefined, undefined);
    const args = studio.launchArguments(['--a'], ['/f'], 'w', undefined, derived);
    assert.equal(args.includes('--editor-name'), false);
  });

  it('T4 an empty name and no workspace file: the list holds no --editor-name', () => {
    const derived = studio.editorNameOf('', undefined);
    const args = studio.launchArguments(['--a'], ['/f'], 'w', undefined, derived);
    assert.equal(args.includes('--editor-name'), false);
  });

  it('T5 CONTROL: without a name the list is the list of the old behaviour; with a name the pair sits before --plans-folder', () => {
    const old = studio.launchArguments(['--a'], ['/f'], 'w', '/p');
    const seq = old[old.indexOf('--editor-seq') + 1];
    assert.deepEqual(old, ['--a', '--editor-folder', '/f', '--editor-window', 'w', '--editor-pid', String(process.pid),
      '--editor-seq', seq, '--plans-folder', '/p']);
    const named = studio.launchArguments(['--a'], ['/f'], 'w', '/p', 'n');
    assert.deepEqual(named.slice(-4), ['--editor-name', 'n', '--plans-folder', '/p']);
    assert.deepEqual(named.slice(-2), ['--plans-folder', '/p']);
  });
});

describe('StudioStart.ensure with the editor name', () => {
  it('T6 the name given in the ask is handed to start as --editor-name followed by the name', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'editorname-handoff-'));
    try {
      const p = ports();
      const setting = { command: '/opt/jawata/studio', args: ['--no-window'], handoffDir };
      await new studio.StudioStart(p, new Map()).ensure('http://127.0.0.1:9', setting, ['/f'], { window: 'w', editorName: 'proj' });
      assert.equal(p.started.length, 1);
      const at = p.started[0][1].indexOf('--editor-name');
      assert.notEqual(at, -1);
      assert.equal(p.started[0][1][at + 1], 'proj');
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });

  it('T6 without an editor name the arguments given to start hold no --editor-name', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'editorname-handoff-'));
    try {
      const p = ports();
      const setting = { command: '/opt/jawata/studio', args: ['--no-window'], handoffDir };
      await new studio.StudioStart(p, new Map()).ensure('http://127.0.0.1:9', setting, ['/f'], { window: 'w' });
      assert.equal(p.started.length, 1);
      assert.equal(p.started[0][1].includes('--editor-name'), false);
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });
});

describe('editorNameOf with the pair a .code-workspace window sends', () => {
  it('N1 name X (Workspace) with the workspace file /p/X.code-workspace gives X', () => {
    assert.equal(studio.editorNameOf('X (Workspace)', '/p/X.code-workspace'), 'X');
  });

  it('N2 name my-project with no workspace file gives my-project', () => {
    assert.equal(studio.editorNameOf('my-project', undefined), 'my-project');
  });

  it('N3 an empty name with the workspace file /a/b/proj.code-workspace gives proj', () => {
    assert.equal(studio.editorNameOf('', '/a/b/proj.code-workspace'), 'proj');
  });

  it('N4 no name and no workspace file gives undefined', () => {
    assert.equal(studio.editorNameOf(undefined, undefined), undefined);
  });
});
