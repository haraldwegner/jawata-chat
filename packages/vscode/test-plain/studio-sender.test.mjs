// The window's report to the studio (src/studio.ts) on its own: no vscode host. The file is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported. Nothing is spawned: the ports record every start.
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
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studiosender-'));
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

/** The number after `--editor-seq` in a command line. */
function seqOf(args) {
  return args[args.indexOf('--editor-seq') + 1];
}

describe('launchArguments: a window with folders', () => {
  it('gives the setting args, one --editor-folder per folder, then the window, the pid and a seq', () => {
    const args = studio.launchArguments(['--background'], ['/a', '/b'], 'w-1');
    assert.deepEqual(args.slice(0, 9), ['--background', '--editor-folder', '/a', '--editor-folder', '/b',
      '--editor-window', 'w-1', '--editor-pid', String(process.pid)]);
    assert.equal(args[9], '--editor-seq');
    assert.match(args[10], /^\d+$/);
    assert.equal(args.length, 11);
  });

  it('a second launch of the same window carries a larger seq, compared as numbers', () => {
    const first = Number(seqOf(studio.launchArguments(['--background'], ['/a'], 'w-1')));
    const second = Number(seqOf(studio.launchArguments(['--background'], ['/a'], 'w-1')));
    assert.ok(second > first, `second seq ${second} is not larger than first ${first}`);
  });
});

describe('launchArguments: the close message of a window', () => {
  it('holds no --editor-folder and holds the window, the pid and the seq', () => {
    const args = studio.launchArguments(['--background'], [], 'w-1');
    assert.equal(args.includes('--editor-folder'), false);
    assert.deepEqual(args.slice(0, 7), ['--background', '--editor-window', 'w-1', '--editor-pid', String(process.pid), '--editor-seq', seqOf(args)]);
    assert.match(seqOf(args), /^\d+$/);
  });
});

describe('launchArguments: a launch with no window id', () => {
  it('holds none of --editor-window, --editor-pid and --editor-seq', () => {
    const args = studio.launchArguments(['--background'], ['/a']);
    assert.deepEqual(args, ['--background', '--editor-folder', '/a']);
    assert.equal(args.includes('--editor-window'), false);
    assert.equal(args.includes('--editor-pid'), false);
    assert.equal(args.includes('--editor-seq'), false);
  });
});

describe('editorFoldersOf', () => {
  it('gives each folder once and none empty', () => {
    assert.deepEqual(studio.editorFoldersOf(['/a', '/a', '  ', '/b'], f => f), ['/a', '/b']);
  });
});

describe('StudioStart.forget', () => {
  it('records one start of the studio with the close message, the seq aside', async () => {
    const p = ports();
    await new studio.StudioStart(p, new Map()).forget({ command: 'the-studio', args: ['--background'], handoffDir: '/h' }, 'w-1');
    assert.equal(p.started.length, 1);
    assert.equal(p.started[0][0], 'the-studio');
    const expected = studio.launchArguments(['--background'], [], 'w-1');
    const got = p.started[0][1];
    assert.deepEqual(got.slice(0, 6), expected.slice(0, 6));
    assert.equal(got.length, expected.length);
    assert.match(seqOf(got), /^\d+$/);
  });

  it('with a setting that has no handoffDir records no start', async () => {
    const p = ports();
    await new studio.StudioStart(p, new Map()).forget({ command: 'the-studio', args: ['--background'] }, 'w-1');
    assert.equal(p.started.length, 0);
  });
});
