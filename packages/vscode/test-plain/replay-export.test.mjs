// The hand-out decision of the extension's activate (src/replayExport.ts) on its own, test mode only and no environment read: no vscode host. The file is compiled alone
// with the package's TypeScript compiler into a fresh folder and imported inside each test, so a missing module fails only that test.
// The extension file (extension.ts) is checked as text: it imports apiFor and its last return goes through it.
import { describe, it } from 'node:test';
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

/** Compiles src/replayExport.ts alone into a fresh folder and returns its apiFor; throws when the compile fails. */
async function loadApiFor() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replayexport-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'replayExport.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(pkgRoot, 'src'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  return (await import(pathToFileURL(path.join(outDir, 'replayExport.js')).href)).apiFor;
}

const api = { screensOwners: ['owner-a'], chat: 'chat' };

describe('apiFor: the hand-out is test mode only', () => {
  it('(a) in test mode apiFor(true, api) returns the very same object', async () => {
    const apiFor = await loadApiFor();
    assert.strictEqual(apiFor(true, api), api);
  });

  it('(c) outside test mode apiFor(false, api) returns undefined', async () => {
    const apiFor = await loadApiFor();
    assert.equal(apiFor(false, api), undefined);
  });
});

describe('the hand-out no longer reads the environment', () => {
  it('(g) outside test mode with JAWATA_SCREENS_REPLAY_OUT set to x it answers undefined', async () => {
    const apiFor = await loadApiFor();
    assert.strictEqual(apiFor(false, { JAWATA_SCREENS_REPLAY_OUT: 'x' }, api), undefined);
  });

  it('(h) neither replayExport.ts nor extension.ts contains the word JAWATA_SCREENS_REPLAY_OUT', () => {
    const replaySource = fs.readFileSync(path.join(pkgRoot, 'src', 'replayExport.ts'), 'utf8');
    const extensionSource = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');
    assert.ok(!replaySource.includes('JAWATA_SCREENS_REPLAY_OUT'), 'replayExport.ts still names the variable');
    assert.ok(!extensionSource.includes('JAWATA_SCREENS_REPLAY_OUT'), 'extension.ts still names the variable');
  });
});

describe('extension.ts wiring (extension.ts as text)', () => {
  const source = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');

  it('(f) extension.ts imports apiFor from ./replayExport and its last return goes through apiFor', () => {
    assert.match(source, /import\s*\{[^}]*\bapiFor\b[^}]*\}\s*from\s*'\.\/replayExport'/);
    assert.ok(source.includes('return { ...apiFor(testMode, {'), 'the return hands the test API out through apiFor(testMode, {');
    assert.ok(!source.includes('return testMode ?'), 'the old return testMode ? line is gone');
  });
});
