// The verdicts of the ABC window checks (src/test-visual/words-window-checks.ts): the idle and working button order, the
// menu with two switches and no microphone, the switches kept on reopen, and no grey text with no completion request.
// No vscode host. The checks file is compiled alone with the package's TypeScript compiler into a fresh folder, and the
// compiled module is imported.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..', '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

let mod;

/** Compile the checks module alone and import it: the test asks only what the module answers. */
before(async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswindow-abc-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'test-visual', 'words-window-checks.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(pkgRoot, 'src', 'test-visual'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'words-window-checks.js')).href);
});

describe('abcOrderIdleVerdict', () => {
  it('passes when ABC stands before Send in the idle row', () => {
    assert.equal(mod.abcOrderIdleVerdict(['ABC', 'Send']).pass, true);
  });
  it('fails when Send stands before ABC in the idle row', () => {
    assert.equal(mod.abcOrderIdleVerdict(['Send', 'ABC']).pass, false);
  });
});

describe('abcOrderWorkingVerdict', () => {
  it('passes when ABC stands before Stop and Queue while an agent works', () => {
    assert.equal(mod.abcOrderWorkingVerdict(['ABC', '■ Stop', 'Queue']).pass, true);
  });
  it('fails when Stop stands before ABC while an agent works', () => {
    assert.equal(mod.abcOrderWorkingVerdict(['■ Stop', 'ABC', 'Queue']).pass, false);
  });
});

describe('abcMenuVerdict', () => {
  const plain = [{ text: 'ABC' }, { text: 'Send' }];
  it('passes for a menu of exactly the two switches in order and no microphone button', () => {
    assert.equal(mod.abcMenuVerdict(['Words from my list', 'Sentences from the model'], plain).pass, true);
  });
  it('fails for a menu with a third label', () => {
    assert.equal(mod.abcMenuVerdict(['Words from my list', 'Sentences from the model', 'Extra'], plain).pass, false);
  });
  it('fails for a menu with the labels swapped', () => {
    assert.equal(mod.abcMenuVerdict(['Sentences from the model', 'Words from my list'], plain).pass, false);
  });
  it('fails when a page button is titled Microphone', () => {
    const page = [...plain, { text: '', title: 'Microphone' }];
    assert.equal(mod.abcMenuVerdict(['Words from my list', 'Sentences from the model'], page).pass, false);
  });
});

describe('abcSwitchesKeptVerdict', () => {
  it('passes when the switches read back equal to what was set', () => {
    assert.equal(mod.abcSwitchesKeptVerdict([false, true], [false, true]).pass, true);
  });
  it('fails when a switch came back different', () => {
    assert.equal(mod.abcSwitchesKeptVerdict([false, true], [true, true]).pass, false);
  });
});

describe('abcNoGreyNoRequestVerdict', () => {
  it('passes for empty grey text and no completion request', () => {
    assert.equal(mod.abcNoGreyNoRequestVerdict('', 0).pass, true);
  });
  it('fails for a non-empty grey text', () => {
    assert.equal(mod.abcNoGreyNoRequestVerdict(' would like', 0).pass, false);
  });
  it('fails when a completion request was logged', () => {
    assert.equal(mod.abcNoGreyNoRequestVerdict('', 1).pass, false);
  });
});

describe('completionRequestsAdded', () => {
  const line = (text) => `2026-12-29 INFO ${text}`;
  const timing = 'complete-timing request=7 kind=phrase arrived=1';
  it('gives 0 for no added lines', () => {
    const before = [line('engine started'), line(timing)];
    assert.equal(mod.completionRequestsAdded(before, before), 0);
  });
  it('gives 0 for added lines that name no completion request', () => {
    const before = [line('engine started')];
    const after = [...before, line('chat opened'), line('window ready')];
    assert.equal(mod.completionRequestsAdded(before, after), 0);
  });
  it('gives 2 for two added complete-timing lines among other added lines', () => {
    const before = [line('engine started')];
    const after = [...before, line('chat opened'), line(timing), line('phrase sent'), line(timing)];
    assert.equal(mod.completionRequestsAdded(before, after), 2);
  });
  it('does not count a complete-timing line that was already in the lines before', () => {
    const before = [line(timing), line('engine started')];
    const after = [...before, line('chat opened')];
    assert.equal(mod.completionRequestsAdded(before, after), 0);
  });
});
