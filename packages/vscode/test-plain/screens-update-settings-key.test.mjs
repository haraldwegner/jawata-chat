// The named argument of updateSettings. The studio's door reads the key `input` (src-tauri/src/manager_service/call_table.rs
// line 99 of the studio repository), so namedArgs must name the settings object `input`. src/host/screensArgKeys.ts is compiled
// alone with the package's TypeScript compiler into a fresh folder and imported.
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
const source = path.join(pkgRoot, 'src', 'host', 'screensArgKeys.ts');

let outDir;
let keys;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensargkeys-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, source,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  keys = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensArgKeys.js')).href);
});

after(() => {
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

describe('updateSettings named argument', () => {
  it('names the settings object input, the key the studio door reads', () => {
    const settings = { updatePolicy: 'ask', autoCheckForUpdates: false };
    const named = keys.namedArgs('updateSettings', [settings]);
    assert.deepEqual(Object.keys(named), ['input']);
    assert.equal(named.input, settings);
  });
});
