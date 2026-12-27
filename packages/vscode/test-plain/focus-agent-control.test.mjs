// The focus chain of the extension's activate (src/focusAgentControl.ts) on its own, test mode only: no vscode host. The file is compiled alone
// with the package's TypeScript compiler into a fresh folder and imported inside each test, so a missing module fails only that test.
// The extension file (extension.ts) is checked as text: it imports focusAgentControl and no longer holds the bare chain.
import { test } from 'node:test';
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

/** Compiles src/focusAgentControl.ts alone into a fresh folder and returns its focusAgentControl; throws when the compile fails. */
async function loadFocusAgentControl() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'focusagent-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'focusAgentControl.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(pkgRoot, 'src'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  return (await import(pathToFileURL(path.join(outDir, 'focusAgentControl.js')).href)).focusAgentControl;
}

const FIRST = 'jawata-agents-view.focus';
const SECOND = 'workbench.action.focusActiveEditorGroup';

test('focusAgentControl runs the agents view focus and then the editor group focus, in that order', async () => {
  const focusAgentControl = await loadFocusAgentControl();
  const ran = [];
  await focusAgentControl(async id => { ran.push(id); }, () => {});
  assert.deepEqual(ran, [FIRST, SECOND]);
});

test('when the second command rejects, the call resolves, reports once with its id and message, and leaves no unhandled rejection', async () => {
  const focusAgentControl = await loadFocusAgentControl();
  const reports = [];
  const unhandled = [];
  const listener = reason => { unhandled.push(reason); };
  process.on('unhandledRejection', listener);
  try {
    await focusAgentControl(async id => {
      if (id === SECOND) throw new Error('boom');
    }, text => { reports.push(text); });
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    process.off('unhandledRejection', listener);
  }
  assert.deepEqual(unhandled, []);
  assert.equal(reports.length, 1);
  assert.ok(reports[0].includes(SECOND), 'the report names the second id');
  assert.ok(reports[0].includes('boom'), 'the report holds the rejection message');
});

test('when the first command rejects, the second command still runs and the report names the first id', async () => {
  const focusAgentControl = await loadFocusAgentControl();
  const ran = [];
  const reports = [];
  await focusAgentControl(async id => {
    ran.push(id);
    if (id === FIRST) throw new Error('no view');
  }, text => { reports.push(text); });
  assert.deepEqual(ran, [FIRST, SECOND]);
  assert.equal(reports.length, 1);
  assert.ok(reports[0].includes(FIRST), 'the report names the first id');
});

test('when both commands resolve, report is not called', async () => {
  const focusAgentControl = await loadFocusAgentControl();
  const reports = [];
  await focusAgentControl(async () => undefined, text => { reports.push(text); });
  assert.deepEqual(reports, []);
});

test('extension.ts imports focusAgentControl, calls it, and no longer holds the bare focus chain', () => {
  const source = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');
  assert.ok(source.includes("import { focusAgentControl } from './focusAgentControl';"));
  assert.ok(source.includes('focusAgentControl('));
  assert.equal(
    source.includes(".then(() => vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup'))"),
    false,
  );
});
