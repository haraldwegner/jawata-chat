// The startup choice of the screens page (src/webview/screensStart.ts) on its own: no webview, no vscode host. The file is compiled alone
// with the package's TypeScript compiler into a fresh folder and imported with stand-in functions. The page file (screens.ts) is checked
// as text: it asks the startup problem before it mounts, and both the problem and the App are drawn by the studio's page, loaded once.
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

let outDir;
let startScreens;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensstart-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'webview', 'screensStart.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(pkgRoot, 'src', 'webview'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  startScreens = (await import(pathToFileURL(path.join(outDir, 'screensStart.js')).href)).startScreens;
});

after(() => {
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

/** Stand-in mounts: each counts its calls and records the problem text it was given. */
function options(overrides = {}) {
  const seen = { askProblem: 0, mountProblem: [], mountWizard: 0, mountApp: 0 };
  const opts = {
    wizard: false,
    askProblem: async () => { seen.askProblem += 1; return null; },
    mountProblem: (text) => { seen.mountProblem.push(text); },
    mountWizard: () => { seen.mountWizard += 1; },
    mountApp: () => { seen.mountApp += 1; },
    ...overrides,
  };
  return { opts, seen };
}

describe('startScreens', () => {
  it('(1) an answer of null mounts the App once and neither the problem nor the wizard', async () => {
    const { opts, seen } = options();
    await startScreens(opts);
    assert.deepEqual(seen, { askProblem: 1, mountProblem: [], mountWizard: 0, mountApp: 1 });
  });

  it('(2) an answer of a problem text mounts the problem once with exactly that text, and not the App', async () => {
    const { opts, seen } = options({ askProblem: async () => 'the settings file is damaged' });
    await startScreens(opts);
    assert.deepEqual(seen.mountProblem, ['the settings file is damaged']);
    assert.equal(seen.mountApp, 0);
    assert.equal(seen.mountWizard, 0);
  });

  it('(3) an answer of an empty string mounts the App', async () => {
    const { opts, seen } = options({ askProblem: async () => '' });
    await startScreens(opts);
    assert.equal(seen.mountApp, 1);
    assert.deepEqual(seen.mountProblem, []);
  });

  it('(4) a rejected question mounts the App', async () => {
    const { opts, seen } = options({ askProblem: async () => { throw new Error('no answer'); } });
    await startScreens(opts);
    assert.equal(seen.mountApp, 1);
    assert.deepEqual(seen.mountProblem, []);
  });

  it('(5) the wizard screen mounts the wizard once and never asks the problem', async () => {
    const { opts, seen } = options({ wizard: true, askProblem: async () => 'a problem' });
    await startScreens(opts);
    assert.equal(seen.mountWizard, 1);
    assert.equal(seen.askProblem, 0);
    assert.equal(seen.mountApp, 0);
    assert.deepEqual(seen.mountProblem, []);
  });
});

describe('screens page wiring (screens.ts as text)', () => {
  const page = fs.readFileSync(path.join(pkgRoot, 'src', 'webview', 'screens.ts'), 'utf8');

  it('(6) the page imports no Svelte screen, asks host.port.startupProblem(), and calls startScreens(', () => {
    assert.equal(/@jawata\/studio-screens|\.svelte['"]/.test(page), false, 'screens.ts imports no Svelte screen');
    assert.ok(page.includes('startScreens('), 'startScreens( is called');
    assert.ok(page.includes('host.port.startupProblem()'), 'the problem is asked through host.port.startupProblem()');
  });

  it('(6) the problem and the App both load the studio page: mountProblem passes the problem text, mountApp passes null', () => {
    assert.ok(/mountProblem:\s*\(problem\)\s*=>\s*\{\s*loadStudioPage\(problem\);?\s*\}/.test(page), 'mountProblem loads the studio page with the problem');
    assert.ok(/mountApp:\s*\(\)\s*=>\s*\{\s*loadStudioPage\(null\);?\s*\}/.test(page), 'mountApp loads the studio page with no problem');
    const calls = page.split('\n').filter((line) => line.includes('loadStudioPage(') && !line.includes('function loadStudioPage'));
    assert.equal(calls.length, 2, `loadStudioPage( is called on ${calls.length} lines`);
  });
});
