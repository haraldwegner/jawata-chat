// The window checks (src/test-visual/words-window-checks.ts): the CHECK line, the grey word count, and the two verdicts for
// Tab and Shift+Tab. No vscode host. The file is compiled alone with the package's TypeScript compiler into a fresh folder,
// and the compiled module is imported.
import { before, describe, it } from 'node:test';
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

/** Compile the checks module alone and import it: the test asks only what the module answers. */
before(async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswindow-'));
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

describe('checkLine', () => {
  it('writes a pass line with its value', () => {
    assert.equal(mod.checkLine('tab-one-word', true, '2 words'), 'CHECK tab-one-word pass 2 words');
  });
  it('writes a fail line with its value', () => {
    assert.equal(mod.checkLine('tab-one-word', false, 'x'), 'CHECK tab-one-word fail x');
  });
  it('writes one line only when the value holds a line break', () => {
    const line = mod.checkLine('grey-appeared', true, 'a\nb\r\nc');
    assert.equal(line.split('\n').length, 1);
    assert.equal(line.includes('\r'), false);
  });
});

describe('greyWordCount', () => {
  it('counts the non-blank runs of the grey text', () => {
    assert.equal(mod.greyWordCount(' would like to go'), 4);
  });
  it('counts an empty or blank grey text as 0', () => {
    assert.equal(mod.greyWordCount(''), 0);
    assert.equal(mod.greyWordCount('   '), 0);
  });
});

describe('tabTookOneWord', () => {
  it('is true when the field gained the leading blanks and the first word of the grey text', () => {
    assert.equal(mod.tabTookOneWord('I would', 'I would like', ' like to go'), true);
  });
  it('is false when the field gained more than one word', () => {
    assert.equal(mod.tabTookOneWord('I would', 'I would like to', ' like to go'), false);
  });
  it('is false when the grey text is blank', () => {
    assert.equal(mod.tabTookOneWord('I would', 'I would   ', '   '), false);
  });
});

describe('shiftTabTookWhole', () => {
  it('is true when the field gained the whole grey text', () => {
    assert.equal(mod.shiftTabTookWhole('I would', 'I would like to go', ' like to go'), true);
  });
  it('is false when the field gained only part of the grey text', () => {
    assert.equal(mod.shiftTabTookWhole('I would', 'I would like', ' like to go'), false);
  });
  it('is false when the grey text is blank', () => {
    assert.equal(mod.shiftTabTookWhole('I would', 'I would   ', '   '), false);
  });
});

describe('emptyFieldDrawsNothing', () => {
  it('is true when the field is empty and no grey word is drawn', () => {
    assert.equal(mod.emptyFieldDrawsNothing('', ''), true);
  });
  it('is false when the field is empty but a grey word is drawn', () => {
    assert.equal(mod.emptyFieldDrawsNothing('', ' would like'), false);
  });
});

describe('greyWordsRiseOneByOne', () => {
  it('is true when the grey word count grows one word at a time', () => {
    assert.equal(mod.greyWordsRiseOneByOne([1, 2, 3, 4]), true);
  });
  it('is false when the grey text jumps to the full text at once', () => {
    assert.equal(mod.greyWordsRiseOneByOne([0, 4]), false);
  });
  it('is false when the count never rises', () => {
    assert.equal(mod.greyWordsRiseOneByOne([2, 2, 2]), false);
  });
});

describe('differentWordContinues', () => {
  it('is true when the grey text changes to a new continuation after he types another word', () => {
    assert.equal(mod.differentWordContinues(' like to go', ' to the shop'), true);
  });
  it('is false when the grey text stays the same', () => {
    assert.equal(mod.differentWordContinues(' like to go', ' like to go'), false);
  });
  it('is false when the grey text restarts with the old words', () => {
    assert.equal(mod.differentWordContinues(' like to go', ' would like to go'), false);
  });
});

describe('typoCorrectedAndRestored', () => {
  it('is true when the space corrects "teh" to "the" and Backspace brings "teh" back', () => {
    assert.equal(mod.typoCorrectedAndRestored('teh ', 'the ', 'teh '), true);
  });
  it('is false when the space leaves "teh" unchanged', () => {
    assert.equal(mod.typoCorrectedAndRestored('teh ', 'teh ', 'teh '), false);
  });
  it('is false when Backspace does not restore "teh"', () => {
    assert.equal(mod.typoCorrectedAndRestored('teh ', 'the ', 'th '), false);
  });
});

describe('projectNameKept', () => {
  it('is true when the field still holds the project name as typed', () => {
    assert.equal(mod.projectNameKept('Forn', 'Forn'), true);
  });
  it('is false when the field holds the common word one keystroke away', () => {
    assert.equal(mod.projectNameKept('Forn', 'Form'), false);
  });
});
