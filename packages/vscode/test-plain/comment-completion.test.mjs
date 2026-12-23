// The word and phrase asks of the comment reply input (src/host/commentCompletion.ts): no vscode host. The file is compiled alone
// with the package's TypeScript compiler into a fresh folder, and the compiled module is imported.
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

let mod;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'commentcompletion-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'commentCompletion.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'commentCompletion.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

// An ask that records its calls and answers with the given value (or rejects when given an Error).
function recordingAsk(answer) {
  const calls = [];
  const ask = async (beforeText, prefix) => {
    calls.push({ before: beforeText, prefix });
    if (answer instanceof Error) { throw answer; }
    return answer;
  };
  return { ask, calls };
}

describe('the typed word', () => {
  it('typedWordBefore gives the word directly before the caret, and empty after a space', () => {
    assert.equal(mod.typedWordBefore('fix the bu', 10), 'bu');
    assert.equal(mod.typedWordBefore('fix the ', 8), '');
  });
});

describe('the completion ask', () => {
  it('completionAsk sends the prefix only when a word is typed', () => {
    const typed = mod.completionAsk('fix the bu', 10);
    assert.equal(typed.before, 'fix the bu');
    assert.equal(typed.prefix, 'bu');
    const none = mod.completionAsk('fix the ', 8);
    assert.equal(none.before, 'fix the ');
    assert.equal('prefix' in none, false);
  });
});

describe('the phrase ask', () => {
  it('phraseAsk is null with the caret mid-text or a word being typed, and carries the whole text at the end after a space', () => {
    assert.equal(mod.phraseAsk('fix the bu', 4), null);
    assert.equal(mod.phraseAsk('fix the bu', 10), null);
    assert.equal(mod.phraseAsk('fix the ', 4), null);
    assert.deepEqual(mod.phraseAsk('fix the ', 8), { before: 'fix the ' });
  });
});

describe('the candidates', () => {
  it('candidatesAt passes before and prefix to ask once and returns its candidates', async () => {
    const { ask, calls } = recordingAsk({ candidates: ['bug', 'build'] });
    const got = await mod.candidatesAt('fix the bu', 10, ask);
    assert.deepEqual(got, ['bug', 'build']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].before, 'fix the bu');
    assert.equal(calls[0].prefix, 'bu');
  });

  it('candidatesAt cuts the candidates to 20', async () => {
    const many = Array.from({ length: 25 }, (_, i) => `w${i}`);
    const { ask } = recordingAsk({ candidates: many });
    const got = await mod.candidatesAt('fix the ', 8, ask);
    assert.equal(got.length, 20);
    assert.deepEqual(got, many.slice(0, 20));
  });

  it('candidatesAt gives an empty list when ask rejects', async () => {
    const { ask } = recordingAsk(new Error('engine down'));
    assert.deepEqual(await mod.candidatesAt('fix the bu', 10, ask), []);
  });
});

describe('the phrase', () => {
  it('phraseAt gives the phrase when the caret is at the end after a space', async () => {
    const { ask, calls } = recordingAsk({ candidates: [], phrase: 'so that it builds' });
    assert.equal(await mod.phraseAt('fix the ', 8, ask), 'so that it builds');
    assert.equal(calls.length, 1);
  });

  it('phraseAt gives an empty string when ask rejects', async () => {
    const { ask } = recordingAsk(new Error('engine down'));
    assert.equal(await mod.phraseAt('fix the ', 8, ask), '');
  });

  it('phraseAt does not call ask when the caret is mid-text', async () => {
    const { ask, calls } = recordingAsk({ candidates: [], phrase: 'x' });
    assert.equal(await mod.phraseAt('fix the bu', 4, ask), '');
    assert.equal(await mod.phraseAt('fix the ', 4, ask), '');
    assert.equal(calls.length, 0);
  });

  it('phraseAt gives an empty string when the answered phrase is not text', async () => {
    const { ask } = recordingAsk({ candidates: [], phrase: 42 });
    assert.equal(await mod.phraseAt('fix the ', 8, ask), '');
  });
});
