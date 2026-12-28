// F1b: the stand-in studio accepts the arguments the extension passes (--editor-window, --editor-pid, --editor-seq)
// and still writes studio-door.json; an unknown word still ends with exit 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const serveStudio = resolve(here, '..', 'screens-proof', 'serveStudio.mjs');

function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'f1b-serve-'));
  const handoff = join(root, 'handoff');
  const editorFolder = join(root, 'editor');
  mkdirSync(handoff);
  mkdirSync(editorFolder);
  const servePath = join(root, 'serve.json');
  writeFileSync(
    servePath,
    JSON.stringify({
      engineUrl: 'http://127.0.0.1:9/screens',
      engineToken: 'engine-token-f1b',
      doorUrl: 'http://127.0.0.1:9/door',
      doorKey: 'door-key-f1b',
      workspace: 'ws-f1b',
    }),
  );
  return { handoff, editorFolder, servePath };
}

function waitFor(predicate, ms) {
  return new Promise((ok) => {
    const started = Date.now();
    const tick = () => {
      if (predicate() || Date.now() - started > ms) return ok(predicate());
      setTimeout(tick, 50);
    };
    tick();
  });
}

test('the stand-in studio takes the extension arguments and writes the door file, and stays alive', async () => {
  const { handoff, editorFolder, servePath } = scratch();
  const child = spawn(process.execPath, [serveStudio, handoff, servePath, '--editor-folder', editorFolder, '--editor-window', 'w-1', '--editor-pid', '123', '--editor-seq', '1'], { stdio: 'ignore' });
  try {
    const door = join(handoff, 'studio-door.json');
    const written = await waitFor(() => existsSync(door), 5000);
    assert.equal(written, true, 'studio-door.json was not written');
    const parsed = JSON.parse(readFileSync(door, 'utf8'));
    assert.deepEqual(parsed, { url: 'http://127.0.0.1:9/door', key: 'door-key-f1b' });
    assert.equal(child.exitCode, null, 'the stand-in studio must stay alive');
  } finally {
    child.kill();
  }
});

test('the stand-in studio ends with exit 2 and writes no door file on an unknown word', async () => {
  const { handoff, editorFolder, servePath } = scratch();
  const code = await new Promise((ok) => {
    const child = spawn(process.execPath, [serveStudio, handoff, servePath, '--editor-folder', editorFolder, '--surprise', 'x'], { stdio: 'ignore' });
    child.on('exit', (c) => ok(c));
  });
  assert.equal(code, 2);
  assert.equal(existsSync(join(handoff, 'studio-door.json')), false);
});
