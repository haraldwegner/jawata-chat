// Tests that the stand-in studio says when its last step has run, and that the helper waits for it.
// (a) and (b) drive the stand-in itself; (c) to (e) drive waitForStandIns from support/stand-in-done.mjs,
// which is imported inside each test so that a missing helper fails only the test that needs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fakeStudio = join(here, 'support', 'fake-studio.cjs');

function freshFolder() {
  return mkdtempSync(join(tmpdir(), 'stand-in-done-'));
}

function startStandIn(dir, steps) {
  const editorFolder = join(dir, 'editor');
  return spawn(process.execPath, [fakeStudio, '--config', JSON.stringify({ dir, steps }), '--editor-folder', editorFolder], { stdio: 'ignore' });
}

function linesOf(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
}

async function until(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) { throw new Error(`timed out waiting for ${label}`); }
    await new Promise(r => setTimeout(r, 10));
  }
}

test('(a) finished.jsonl appears only after the answer file exists', async () => {
  const dir = freshFolder();
  try {
    startStandIn(dir, [{ afterMs: 300, state: 'ready', message: 'one' }]);
    await until(() => linesOf(join(dir, 'launches.jsonl')).length > 0, 5000, 'launches.jsonl');
    assert.equal(existsSync(join(dir, 'finished.jsonl')), false, 'finished.jsonl must not exist before the step ran');
    await until(() => linesOf(join(dir, 'finished.jsonl')).length > 0, 5000, 'finished.jsonl');
    const finished = linesOf(join(dir, 'finished.jsonl'));
    assert.equal(finished.length, 1, 'finished.jsonl holds exactly one line');
    const answers = readdirSync(dir).filter(n => n.endsWith('.json'));
    assert.equal(answers.length, 1, 'the answer file exists when the line appears');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(b) finished.jsonl is written once, after the last of two steps ran', async () => {
  const dir = freshFolder();
  try {
    startStandIn(dir, [{ afterMs: 0, state: 'ready', message: 'first' }, { afterMs: 200, state: 'ready', message: 'second' }]);
    await until(() => linesOf(join(dir, 'finished.jsonl')).length > 0, 5000, 'finished.jsonl');
    const answerName = readdirSync(dir).find(n => n.endsWith('.json'));
    assert.ok(answerName, 'an answer file exists when the line appears');
    const answer = JSON.parse(readFileSync(join(dir, answerName), 'utf8'));
    assert.equal(answer.message, 'second', 'the answer file holds the second step body when the line appears');
    assert.equal(linesOf(join(dir, 'finished.jsonl')).length, 1, 'finished.jsonl is written once');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(c) waitForStandIns waits for the finish line and then nothing writes again', async () => {
  const { waitForStandIns } = await import('./support/stand-in-done.mjs');
  const dir = freshFolder();
  try {
    startStandIn(dir, [{ afterMs: 400, state: 'ready', message: 'late' }]);
    await until(() => linesOf(join(dir, 'launches.jsonl')).length > 0, 5000, 'launches.jsonl');
    let resolved = false;
    const pending = waitForStandIns(dir, 5000).then(() => { resolved = true; });
    await new Promise(r => setTimeout(r, 100));
    assert.equal(resolved, false, 'still pending 100 ms after the launch');
    await pending;
    assert.equal(resolved, true, 'resolves once the finish line exists');
    const before = readdirSync(dir).sort();
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(readdirSync(dir).sort(), before, 'nothing writes in the folder any more');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(d) waitForStandIns rejects naming the folder when the counts stay unequal', async () => {
  const { waitForStandIns } = await import('./support/stand-in-done.mjs');
  const dir = freshFolder();
  try {
    writeFileSync(join(dir, 'launches.jsonl'), JSON.stringify({ argv: [], folders: [], id: 'x' }) + '\n');
    await assert.rejects(waitForStandIns(dir, 200), (err) => {
      assert.ok(err instanceof Error, 'an Error');
      assert.ok(err.message.includes(dir), `the message names the folder: ${err.message}`);
      return true;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(e) waitForStandIns resolves at once in a folder with no launches.jsonl', async () => {
  const { waitForStandIns } = await import('./support/stand-in-done.mjs');
  const dir = freshFolder();
  try {
    const started = Date.now();
    await waitForStandIns(dir, 5000);
    assert.ok(Date.now() - started < 1000, 'resolves without waiting out the timeout');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
