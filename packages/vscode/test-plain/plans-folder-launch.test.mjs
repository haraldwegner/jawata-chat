// The studio's launch with a plans folder (src/studio.ts) on its own: no vscode host. The file is compiled alone with the package's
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

let studio;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plansfolder-'));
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

describe('launchArguments with a plans folder', () => {
  it('ends with --plans-folder and the folder, after the editor-window arguments', () => {
    const args = studio.launchArguments(['--a'], ['/f'], 'w', '/p');
    assert.deepEqual(args.slice(-2), ['--plans-folder', '/p']);
    assert.deepEqual(args.slice(0, 6), ['--a', '--editor-folder', '/f', '--editor-window', 'w', '--editor-pid']);
    assert.equal(args[7], '--editor-seq');
    assert.ok(args.indexOf('--editor-window') < args.indexOf('--plans-folder'));
  });

  it('without a plans folder the output is the same as before, with and without a window', () => {
    assert.deepEqual(studio.launchArguments(['--a'], ['/f']), ['--a', '--editor-folder', '/f']);
    const named = studio.launchArguments(['--a'], ['/f'], 'w');
    assert.deepEqual(named.slice(0, 6), ['--a', '--editor-folder', '/f', '--editor-window', 'w', '--editor-pid']);
    assert.equal(named.length, 9);
    assert.equal(named.includes('--plans-folder'), false);
  });

  it('an empty plans folder adds nothing', () => {
    assert.deepEqual(studio.launchArguments(['--a'], ['/f'], undefined, ''), ['--a', '--editor-folder', '/f']);
  });
});

describe('launchArguments with a workspace file', () => {
  it('gives --editor-workspace-file <path> right after the folders when a workspace file is given, and none when none is given', () => {
    const args = studio.launchArguments(['--a'], ['/f1', '/f2'], 'w', undefined, '/h/ws.code-workspace');
    assert.deepEqual(args.slice(0, 10), ['--a', '--editor-folder', '/f1', '--editor-folder', '/f2', '--editor-workspace-file', '/h/ws.code-workspace', '--editor-window', 'w', '--editor-pid']);
    assert.equal(studio.launchArguments(['--a'], ['/f1']).includes('--editor-workspace-file'), false);
    assert.equal(studio.launchArguments(['--a'], ['/f1'], 'w', undefined, undefined).includes('--editor-workspace-file'), false);
    assert.equal(studio.launchArguments(['--a'], ['/f1'], 'w', undefined, '').includes('--editor-workspace-file'), false);
  });
});

describe('StudioStart.ensure with a plans folder', () => {
  it('starts the studio with --plans-folder in the arguments given to start', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plansfolder-handoff-'));
    try {
      const p = ports();
      const setting = { command: '/opt/jawata/studio', args: ['--no-window'], handoffDir };
      await new studio.StudioStart(p, new Map()).ensure('http://127.0.0.1:9', setting, ['/f'], { again: true, window: 'w', plansFolder: '/p' });
      assert.equal(p.started.length, 1);
      assert.deepEqual(p.started[0][1].slice(-2), ['--plans-folder', '/p']);
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });

  it('a second ask with a plans folder during a hand-off under way starts the studio again and does not join the first', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plansfolder-join-'));
    try {
      const p = ports();
      const setting = { command: '/opt/jawata/studio', args: ['--no-window'], handoffDir };
      const register = new Map();
      const first = new studio.StudioStart(p, register).ensure('http://127.0.0.1:9', setting, ['/f'], { window: 'w' });
      const second = new studio.StudioStart(p, register).ensure('http://127.0.0.1:9', setting, ['/f'], { again: true, window: 'w', plansFolder: '/p' });
      await Promise.all([first, second]);
      assert.equal(p.started.length, 2);
      assert.deepEqual(p.started[1][1].slice(-2), ['--plans-folder', '/p']);
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });
});
