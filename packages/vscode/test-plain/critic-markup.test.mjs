// The critic marks reader and its edits (src/markdown/criticMarkup.ts) on their own: no vscode host. The file is compiled alone with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported. The expectations come from the Java reference
// (CriticMarkup.java and its tests CriticMarkupTest.java and CalloutsTest.java in the Eclipse bundle).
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
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'criticmarkup-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'markdown', 'criticMarkup.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'markdown', 'criticMarkup.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const fixture = () => fs.readFileSync(path.join(here, 'fixtures', 'callouts.md'), 'utf8');
const kinds = (list) => list.map((mark) => mark.kind);
const texts = (list) => list.map((mark) => mark.text);

describe('reading the marks', () => {
  it('each of the three marks parses with its offsets', () => {
    const text = 'a {>>why?<<} b {++new++} c {--old--} d';
    const marks = mod.marks(text);
    assert.deepEqual(kinds(marks), ['COMMENT', 'ADDITION', 'REMOVAL']);
    assert.deepEqual(texts(marks), ['why?', 'new', 'old']);
    assert.equal(text.slice(marks[0].start, marks[0].end), '{>>why?<<}');
    assert.equal(text.slice(marks[1].start, marks[1].end), '{++new++}');
    assert.equal(text.slice(marks[2].start, marks[2].end), '{--old--}');
  });

  it('a mark inside a fenced code block or an inline code span stays text', () => {
    assert.deepEqual(mod.marks('```\n{>>not a comment<<}\n```\n'), []);
    assert.deepEqual(mod.marks('the form is `{++x++}` in code'), []);
    assert.equal(mod.marks('```\ncode\n```\n{>>real<<}').length, 1);
  });

  it('an unclosed mark stays text', () => {
    assert.deepEqual(mod.marks('a {>>never closed and {++ also not'), []);
  });

  it('a stray opener ends at the blank line, with Unix and with Windows line endings alike', () => {
    const unix = 'start {>>never closed\n\nnext paragraph {>>real<<} end';
    assert.deepEqual(texts(mod.marks(unix)), ['real'], 'with Unix line breaks');
    assert.deepEqual(texts(mod.marks(unix.replace(/\n/g, '\r\n'))), ['real'], 'with Windows line breaks');
  });

  it('a mark does not cross a blank line', () => {
    const marks = mod.marks('stray {>>never closed\n\nnext paragraph {>>real<<} end');
    assert.equal(marks.length, 1);
    assert.equal(marks[0].text, 'real');
  });

  it('a mark inside another mark is not listed separately', () => {
    const text = 'a {++x {>>c<<} y++} b';
    const marks = mod.marks(text);
    assert.equal(marks.length, 1, JSON.stringify(marks));
    assert.equal(marks[0].kind, 'ADDITION');
  });

  it('markAt finds the mark containing an offset and the one touching its end', () => {
    const text = 'a {++new++} b';
    const mark = mod.markAt(text, 5);
    assert.equal(mark.kind, 'ADDITION');
    assert.equal(mark.text, 'new');
    assert.equal(mod.markAt(text, mark.end).kind, 'ADDITION');
    assert.equal(mod.markAt(text, mark.end + 1), undefined);
    assert.equal(mod.markAt('plain {>>c<<} text', 1), undefined);
  });
});

describe('the commands', () => {
  it('comment inserts the mark at the selection end and nothing else changes', () => {
    const text = 'Make this clearer, please.';
    const selectionEnd = text.indexOf('clearer') + 'clearer'.length;
    const edit = mod.comment(selectionEnd, 'which part?');
    assert.equal(mod.applyEdit(text, edit), 'Make this clearer{>>which part?<<}, please.');
  });

  it('suggestChange gives the removal of the selection followed by an addition', () => {
    const text = 'Use the old name here.';
    const start = text.indexOf('old');
    assert.equal(mod.applyEdit(text, mod.suggestChange(text, start, start + 3, 'new')), 'Use the {--old--}{++new++} name here.');
    assert.equal(mod.applyEdit(text, mod.suggestChange(text, start, start + 3, '')), 'Use the {--old--}{++++} name here.');
  });

  it('accepting an addition leaves its text and removes its marks', () => {
    const text = 'a {++new++} b';
    assert.equal(mod.applyEdit(text, mod.accept(mod.markAt(text, 5))), 'a new b');
  });

  it('accepting a removal deletes the text with its mark', () => {
    const text = 'a {--old--} b';
    assert.equal(mod.applyEdit(text, mod.accept(mod.markAt(text, 5))), 'a  b');
  });

  it('rejecting an addition removes it, rejecting a removal leaves its text', () => {
    const addition = 'a {++new++} b';
    assert.equal(mod.applyEdit(addition, mod.reject(mod.markAt(addition, 5))), 'a  b');
    const removal = 'a {--old--} b';
    assert.equal(mod.applyEdit(removal, mod.reject(mod.markAt(removal, 5))), 'a old b');
  });

  it('resolving a comment removes it, resolving any other mark changes nothing', () => {
    const text = 'a {>>note<<} b {++x++}';
    assert.equal(mod.applyEdit(text, mod.resolve(mod.markAt(text, 4))), 'a  b {++x++}');
    assert.equal(mod.resolve(mod.markAt(text, text.length - 2)), null);
  });

  it('every command changes only the bytes of its own mark', () => {
    const text = 'before {>>c<<} between {++a++} after {--r--} end';
    for (const mark of mod.marks(text)) {
      for (const edit of [mod.accept(mark), mod.reject(mark), mod.resolve(mark)]) {
        if (!edit) { continue; }
        const result = mod.applyEdit(text, edit);
        assert.equal(result.slice(0, mark.start), text.slice(0, mark.start), JSON.stringify(edit));
        assert.equal(result.slice(result.length - (text.length - mark.end)), text.slice(mark.end), JSON.stringify(edit));
      }
    }
  });
});

describe('the callouts', () => {
  it('calloutHtml gives the Java elements for each mark, with its text escaped', () => {
    const [comment] = mod.marks('{>>a < b<<}');
    assert.match(mod.calloutHtml(comment), /^<span class="jawata-comment" title="comment" style="[^"]*">&#128172; a &lt; b<\/span>$/);
    const [addition] = mod.marks('{++x & y++}');
    assert.match(mod.calloutHtml(addition), /^<ins class="jawata-addition" title="suggested addition" style="[^"]*">x &amp; y<\/ins>$/);
    const [removal] = mod.marks('{--old--}');
    assert.match(mod.calloutHtml(removal), /^<del class="jawata-removal" title="suggested removal" style="[^"]*">old<\/del>$/);
  });
});

describe('the fixture', () => {
  it('the fixture read as text lists its two typed marks and not the mark inside its code block', () => {
    const marks = mod.marks(fixture());
    assert.deepEqual(kinds(marks), ['ADDITION', 'REMOVAL']);
    assert.deepEqual(texts(marks), ['by hand', 'typed by hand']);
  });
});
