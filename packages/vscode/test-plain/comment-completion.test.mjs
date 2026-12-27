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

// A phrase ask that records the typed text it gets and answers with the given value (or rejects when given an Error).
function recordingPhraseAsk(answer) {
  const calls = [];
  const askPhrase = async (typed) => {
    calls.push(typed);
    if (answer instanceof Error) { throw answer; }
    return answer;
  };
  return { askPhrase, calls };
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
  it('(a) phraseAsk asks for the typed text at the end of a text with a letter in it, from the first letters on', () => {
    assert.deepEqual(mod.phraseAsk('fix th', 6), { typed: 'fix th' });
    assert.deepEqual(mod.phraseAsk('fix the ', 8), { typed: 'fix the ' });
  });

  it('(a) phraseAsk is null for an empty text, for a blank text, and with the offset not at the end of the text', () => {
    assert.equal(mod.phraseAsk('', 0), null);
    assert.equal(mod.phraseAsk('   ', 3), null);
    assert.equal(mod.phraseAsk('fix the bu', 4), null);
  });

  it('(c) phraseOf gives the phrase of an answer when it is text', () => {
    assert.equal(mod.phraseOf({ candidates: [], phrase: 'so that it builds', done: true }), 'so that it builds');
  });

  it('(c) phraseOf gives an empty string for an answer without phrase, with a phrase that is not text, with an empty phrase, and for null or undefined', () => {
    assert.equal(mod.phraseOf({ candidates: [] }), '');
    assert.equal(mod.phraseOf({ candidates: [], phrase: 42 }), '');
    assert.equal(mod.phraseOf({ candidates: [], phrase: '' }), '');
    assert.equal(mod.phraseOf(null), '');
    assert.equal(mod.phraseOf(undefined), '');
  });

  it('(d) phraseAt calls askPhrase once with the typed text and answers the phrase of its answer', async () => {
    const { askPhrase, calls } = recordingPhraseAsk({ candidates: [], phrase: 'so that it builds', done: true });
    assert.equal(await mod.phraseAt('fix the ', 8, askPhrase), 'so that it builds');
    assert.deepEqual(calls, ['fix the ']);
  });

  it('(d) phraseAt answers an empty string without calling askPhrase when there is no phrase ask', async () => {
    const { askPhrase, calls } = recordingPhraseAsk({ candidates: [], phrase: 'x' });
    assert.equal(await mod.phraseAt('   ', 3, askPhrase), '');
    assert.equal(await mod.phraseAt('fix the bu', 4, askPhrase), '');
    assert.equal(calls.length, 0);
  });

  it('(d) phraseAt answers an empty string when askPhrase rejects', async () => {
    const { askPhrase } = recordingPhraseAsk(new Error('engine down'));
    assert.equal(await mod.phraseAt('fix th', 6, askPhrase), '');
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

describe('the sources of the comment completion', () => {
  it('(e) the provider checks for a cancelled request, so a request answered after a newer key does not draw', () => {
    const provider = fs.readFileSync(path.join(pkgRoot, 'src', 'host', 'commentCompletionProvider.ts'), 'utf8');
    assert.match(provider, /isCancellationRequested/);
  });

  it('(e) the wiring in extension.ts asks the phrase with stream false through completePhrase', () => {
    const extension = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');
    assert.match(extension, /stream: false/);
    assert.match(extension, /completePhrase\(/);
  });
});
