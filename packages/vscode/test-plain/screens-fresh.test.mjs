// Tests scripts/check-screens-fresh.mjs: the built Screens page is not older than its source, and the packed bundle draws no stale line.
// Every fixture lives in a scratch folder under the system temp folder, removed at the end of each test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawnWordsIn, staleBuiltFiles } from '../../../scripts/check-screens-fresh.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts', 'check-screens-fresh.mjs');
const WORD = 'JAWATA runtime not downloaded';

// A scratch folder, and a helper that writes a file in it (making its folders) and sets its modification time to `seconds` since the epoch.
function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'screens-fresh-'));
  const put = (rel, text, seconds) => {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    if (seconds !== undefined) utimesSync(file, seconds, seconds);
    return file;
  };
  return { root, put, done: () => rmSync(root, { recursive: true, force: true }) };
}

const OLD = 1_000_000;
const NEW = OLD + 10;

test('a built copy older than its source is listed, a built copy newer than its source gives an empty list', () => {
  const s = scratch();
  try {
    s.put('src/app.svelte', 'a', NEW);
    s.put('built/app.svelte', 'a', OLD);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'built')), ['app.svelte']);
    s.put('built/app.svelte', 'a', NEW + 10);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'built')), []);
  } finally {
    s.done();
  }
});

test('a source file with no built counterpart is listed', () => {
  const s = scratch();
  try {
    s.put('src/lib/tool.js', 'a', OLD);
    s.put('built/other.js', 'a', OLD);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'built')), ['lib/tool.js']);
  } finally {
    s.done();
  }
});

test('a .ts source is matched to its .js counterpart', () => {
  const s = scratch();
  try {
    s.put('src/main.ts', 'a', OLD);
    s.put('built/main.js', 'a', NEW);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'built')), []);
    s.put('built/main.ts', 'a', NEW);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'built')), []);
  } finally {
    s.done();
  }
});

test('a .test. file and a .d.ts file with no counterpart are not listed', () => {
  const s = scratch();
  try {
    s.put('src/a.test.ts', 'a', OLD);
    s.put('src/types.d.ts', 'a', OLD);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'built')), []);
  } finally {
    s.done();
  }
});

test('a builtDir that does not exist lists every non-ignored source file', () => {
  const s = scratch();
  try {
    s.put('src/a.ts', 'a', OLD);
    s.put('src/b.test.ts', 'a', OLD);
    s.put('src/c.d.ts', 'a', OLD);
    s.put('src/deep/d.css', 'a', OLD);
    assert.deepEqual(staleBuiltFiles(join(s.root, 'src'), join(s.root, 'missing-built')), ['a.ts', 'deep/d.css']);
  } finally {
    s.done();
  }
});

test('a srcDir that does not exist throws with its name in the message', () => {
  const s = scratch();
  try {
    const missing = join(s.root, 'no-such-src');
    assert.throws(() => staleBuiltFiles(missing, join(s.root, 'built')), (err) => err.message.includes('no-such-src'));
  } finally {
    s.done();
  }
});

test('drawnWordsIn returns the word a bundle file holds and an empty list for a bundle without it', () => {
  const s = scratch();
  try {
    const bundle = s.put('bundle.js', `var x = "${WORD}";`);
    assert.deepEqual(drawnWordsIn(bundle, [WORD]), [WORD]);
    const clean = s.put('clean.js', 'var x = 1;');
    assert.deepEqual(drawnWordsIn(clean, [WORD]), []);
  } finally {
    s.done();
  }
});

test('drawnWordsIn throws naming a bundle file that is missing', () => {
  const s = scratch();
  try {
    const missing = join(s.root, 'screens-webview.js');
    assert.throws(() => drawnWordsIn(missing, [WORD]), (err) => err.message.includes('screens-webview.js'));
  } finally {
    s.done();
  }
});

// The command line, run in a scratch repository laid out as the script expects.
function cli(argument, layout) {
  const s = scratch();
  try {
    layout(s);
    const run = spawnSync(process.execPath, [SCRIPT, argument], {
      encoding: 'utf8',
      env: { ...process.env, JAWATA_CHAT_ROOT: s.root },
    });
    return run;
  } finally {
    s.done();
  }
}

test('the command line built exits 1 with a stale line for a stale copy', () => {
  const run = cli('built', (s) => {
    s.put('packages/studio-screens/src/app.svelte', 'a', NEW);
    s.put('packages/studio-screens/dist/src/app.svelte', 'a', OLD);
  });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /^stale built copy of the Screens page: app\.svelte/m);
});

test('the command line built exits 0 with an ok line for a fresh copy', () => {
  const run = cli('built', (s) => {
    s.put('packages/studio-screens/src/app.svelte', 'a', OLD);
    s.put('packages/studio-screens/dist/src/app.svelte', 'a', NEW);
  });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^ok: /m);
});

test('the command line bundle exits 1 with the drawn-word line for a bundle holding the stale line', () => {
  const run = cli('bundle', (s) => {
    s.put('packages/vscode/dist/screens-webview.js', `x("${WORD}")`);
  });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /^the packed Screens bundle still draws: JAWATA runtime not downloaded/m);
});

test('the command line bundle exits 0 for a bundle that does not hold the stale line', () => {
  const run = cli('bundle', (s) => {
    s.put('packages/vscode/dist/screens-webview.js', 'x("fresh")');
  });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^ok: /m);
});

test('the command line exits 2 for an unknown argument', () => {
  const run = cli('nonsense', () => {});
  assert.equal(run.status, 2, run.stdout + run.stderr);
});
