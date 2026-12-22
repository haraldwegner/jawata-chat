// The critic marks' thread and action rules (src/markdown/criticActions.ts) on their own: no vscode host. Both files are compiled with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported. The reader's edits are in criticMarkup.ts.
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

let actions;
let markup;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'criticactions-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'markdown', 'criticActions.ts'), path.join(pkgRoot, 'src', 'markdown', 'criticMarkup.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  actions = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'markdown', 'criticActions.js')).href);
  markup = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'markdown', 'criticMarkup.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

describe('thread context and actions by mark kind', () => {
  it('each mark kind has its own thread context value', () => {
    assert.equal(actions.threadContextOf('COMMENT'), 'jawataCritic.comment');
    assert.equal(actions.threadContextOf('ADDITION'), 'jawataCritic.addition');
    assert.equal(actions.threadContextOf('REMOVAL'), 'jawataCritic.removal');
  });

  it('a comment offers resolve only; an addition and a removal offer accept and reject', () => {
    assert.deepEqual(actions.actionsOf('COMMENT'), ['resolve']);
    assert.deepEqual(actions.actionsOf('ADDITION'), ['accept', 'reject']);
    assert.deepEqual(actions.actionsOf('REMOVAL'), ['accept', 'reject']);
  });
});

describe('threads of a text', () => {
  it('one entry per mark gives its start, end, text and context value', () => {
    const text = 'a {>>why?<<} b {++new++} c {--old--} d';
    assert.deepEqual(actions.threadsOf(text), [
      { start: 2, end: 12, text: 'why?', contextValue: 'jawataCritic.comment' },
      { start: 15, end: 24, text: 'new', contextValue: 'jawataCritic.addition' },
      { start: 27, end: 36, text: 'old', contextValue: 'jawataCritic.removal' },
    ]);
  });

  it('a mark inside a fenced code block gives no thread', () => {
    assert.deepEqual(actions.threadsOf('```\n{>>not a comment<<}\n```\n'), []);
  });
});

describe('the edit of a thread action', () => {
  it('accept on an addition puts its text in the file and removes its mark', () => {
    const text = 'a {++new++} b';
    const edit = actions.editForAction(text, 4, 'accept');
    assert.equal(markup.applyEdit(text, edit), 'a new b');
  });

  it('reject on an addition removes the mark with its text', () => {
    const text = 'a {++new++} b';
    const edit = actions.editForAction(text, 4, 'reject');
    assert.equal(markup.applyEdit(text, edit), 'a  b');
  });

  it('reject on a removal leaves its text and removes the mark', () => {
    const text = 'a {--old--} b';
    const edit = actions.editForAction(text, 4, 'reject');
    assert.equal(markup.applyEdit(text, edit), 'a old b');
  });

  it('accept on a removal takes its text out', () => {
    const text = 'a {--old--} b';
    const edit = actions.editForAction(text, 4, 'accept');
    assert.equal(markup.applyEdit(text, edit), 'a  b');
  });

  it('resolve on a comment takes the comment away', () => {
    const text = 'a {>>why?<<} b';
    const edit = actions.editForAction(text, 4, 'resolve');
    assert.equal(markup.applyEdit(text, edit), 'a  b');
  });

  it('null when there is no mark at the offset', () => {
    assert.equal(actions.editForAction('a {>>why?<<} b', 0, 'resolve'), null);
  });

  it('null for resolve of an addition', () => {
    assert.equal(actions.editForAction('a {++new++} b', 4, 'resolve'), null);
  });

  it('a removal and an addition touching each other: the offset at the addition start acts on the addition, the offset at the removal start on the removal', () => {
    const text = 'a {--old--}{++new++} b';
    assert.deepEqual(actions.editForAction(text, 11, 'accept'), { offset: 11, length: 9, replacement: 'new' });
    assert.deepEqual(actions.editForAction(text, 11, 'reject'), { offset: 11, length: 9, replacement: '' });
    assert.deepEqual(actions.editForAction(text, 2, 'reject'), { offset: 2, length: 9, replacement: 'old' });
    assert.deepEqual(actions.editForAction(text, 2, 'accept'), { offset: 2, length: 9, replacement: '' });
    assert.equal(markup.applyEdit(text, actions.editForAction(text, 11, 'accept')), 'a {--old--}new b');
  });

  it('null for accept of a comment', () => {
    assert.equal(actions.editForAction('a {>>why?<<} b', 4, 'accept'), null);
  });

  it('null for an unknown action', () => {
    assert.equal(actions.editForAction('a {++new++} b', 4, 'frobnicate'), null);
  });
});

describe('the edit of an authoring command', () => {
  it('comment inserts the typed text in a comment mark right after the selection', () => {
    const text = 'one two three';
    const edit = actions.authoringEdit(text, 4, 7, 'comment', 'why');
    assert.equal(markup.applyEdit(text, edit), 'one two{>>why<<} three');
  });

  it('suggest marks the selection removed and opens an addition after it', () => {
    const text = 'one two three';
    const edit = actions.authoringEdit(text, 4, 7, 'suggest', 'TWO');
    assert.equal(markup.applyEdit(text, edit), 'one {--two--}{++TWO++} three');
  });

  it('null for a command it does not know', () => {
    assert.equal(actions.authoringEdit('one two', 0, 3, 'frobnicate', 'x'), null);
  });

  it('null for suggest when the selection is empty', () => {
    assert.equal(actions.authoringEdit('one two', 4, 4, 'suggest', 'x'), null);
  });
});

describe('every edit touches only its mark or selection, and the result stays plain text', () => {
  const text = 'head {++new++} middle {>>why?<<} tail';

  it('accept, reject and resolve leave every byte outside the touched mark unchanged', () => {
    for (const [offset, action] of [[7, 'accept'], [7, 'reject'], [23, 'resolve']]) {
      const edit = actions.editForAction(text, offset, action);
      assert.ok(edit, `${action} gives an edit`);
      const result = markup.applyEdit(text, edit);
      assert.equal(result.slice(0, edit.offset), text.slice(0, edit.offset), `${action}: before unchanged`);
      assert.equal(result.slice(result.length - (text.length - edit.offset - edit.length)), text.slice(edit.offset + edit.length), `${action}: after unchanged`);
    }
  });

  it('comment and suggest leave every byte outside the selection unchanged', () => {
    const plain = 'one two three';
    for (const [command, typed] of [['comment', 'why'], ['suggest', 'TWO']]) {
      const edit = actions.authoringEdit(plain, 4, 7, command, typed);
      const result = markup.applyEdit(plain, edit);
      assert.equal(result.slice(0, 4), 'one ', `${command}: before unchanged`);
      assert.equal(result.slice(result.length - 6), ' three', `${command}: after unchanged`);
    }
  });

  it('the result of every edit re-reads as marks of plain text with no stray delimiter', () => {
    const edit = actions.authoringEdit('one two three', 4, 7, 'suggest', 'TWO');
    const result = markup.applyEdit('one two three', edit);
    assert.deepEqual(markup.marks(result).map(m => m.kind), ['REMOVAL', 'ADDITION']);
    assert.equal(result.replace(/\{--|--\}|\{\+\+|\+\+\}/g, ''), 'one twoTWO three');
  });
});
