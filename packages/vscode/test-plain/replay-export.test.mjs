// The replay hand-out decision of the extension's activate (src/replayExport.ts) on its own: no vscode host. The file is compiled alone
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

describe('apiFor: the replay hand-out decision', () => {
  it('(a) in test mode with an empty env it returns the very same object', async () => {
    const apiFor = await loadApiFor();
    assert.strictEqual(apiFor(true, {}, api), api);
  });

  it('(b) outside test mode with JAWATA_SCREENS_REPLAY_OUT set it returns the very same object, so screensOwners is reachable', async () => {
    const apiFor = await loadApiFor();
    const out = apiFor(false, { JAWATA_SCREENS_REPLAY_OUT: '/tmp/out.json' }, api);
    assert.strictEqual(out, api);
    assert.deepEqual(out.screensOwners, ['owner-a']);
  });

  it('(c) outside test mode with the variable unset it returns undefined', async () => {
    const apiFor = await loadApiFor();
    assert.equal(apiFor(false, {}, api), undefined);
  });

  it('(d) outside test mode with the variable set to the empty string it returns undefined', async () => {
    const apiFor = await loadApiFor();
    assert.equal(apiFor(false, { JAWATA_SCREENS_REPLAY_OUT: '' }, api), undefined);
  });

  it('(e) outside test mode with only JAWATA_SCREENS_RECORD set it returns undefined', async () => {
    const apiFor = await loadApiFor();
    assert.equal(apiFor(false, { JAWATA_SCREENS_RECORD: '/tmp/rec' }, api), undefined);
  });
});

describe('extension.ts wiring (extension.ts as text)', () => {
  const source = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');

  it('(f) extension.ts imports apiFor from ./replayExport and its last return goes through apiFor', () => {
    assert.match(source, /import\s*\{[^}]*\bapiFor\b[^}]*\}\s*from\s*'\.\/replayExport'/);
    assert.ok(source.includes('return apiFor(testMode, process.env, {'), 'the return reads return apiFor(testMode, process.env, {');
    assert.ok(!source.includes('return testMode ?'), 'the old return testMode ? line is gone');
  });
});
