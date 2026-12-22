// The critic-mark commands and comment-thread menus (package.json contributes, and the sources of every package): read as text, no compile,
// no vscode host. The rules: five commands with their titles, each hidden from the command palette; the thread menus hold exactly the
// entries of the design, each under its commentController and commentThread; and no agent path names one of the five commands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES = join(PACKAGE, '..');
const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
const contributes = manifest.contributes;
const CONTROLLER = 'commentController == jawataChat.criticMarks';

const FIVE = {
  'jawataChat.criticComment': 'Comment',
  'jawataChat.criticSuggestChange': 'Suggest change',
  'jawataChat.criticAccept': 'Accept',
  'jawataChat.criticReject': 'Reject',
  'jawataChat.criticResolve': 'Resolve',
};

function walkTs(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walkTs(full, found);
    } else if (name.endsWith('.ts')) {
      found.push(full);
    }
  }
  return found;
}

function sourceFiles() {
  const files = [];
  for (const pkg of readdirSync(PACKAGES)) {
    const src = join(PACKAGES, pkg, 'src');
    try {
      if (statSync(src).isDirectory()) { walkTs(src, files); }
    } catch {
      // a package without a src folder has no source to read
    }
  }
  return files;
}

test('the five critic commands are contributed with exactly their titles', () => {
  for (const [id, title] of Object.entries(FIVE)) {
    const command = contributes.commands.find(c => c.command === id);
    assert.ok(command, `${id} is contributed`);
    assert.equal(command.title, title, `${id} has its title`);
  }
});

test('each of the five critic commands is hidden from the command palette with the when text false', () => {
  const palette = contributes.menus.commandPalette ?? [];
  for (const id of Object.keys(FIVE)) {
    const entry = palette.find(e => e.command === id);
    assert.ok(entry, `${id} is listed in the command palette`);
    assert.strictEqual(entry.when, 'false', `${id} is hidden from the palette`);
  }
});

test('the comment-thread context menu holds exactly the two authoring commands, each under the critic controller', () => {
  const entries = contributes.menus['comments/commentThread/context'] ?? [];
  assert.deepStrictEqual(entries.map(e => e.command).sort(), ['jawataChat.criticComment', 'jawataChat.criticSuggestChange']);
  for (const entry of entries) {
    assert.strictEqual(entry.when, CONTROLLER, `${entry.command} is under the critic controller`);
  }
});

test('the comment-thread title menu holds Accept and Reject for an addition and for a removal, and Resolve for a comment', () => {
  const entries = contributes.menus['comments/commentThread/title'] ?? [];
  const pairs = entries.map(e => [e.command, e.when]).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const expected = [
    ['jawataChat.criticAccept', `${CONTROLLER} && commentThread == jawataCritic.addition`],
    ['jawataChat.criticAccept', `${CONTROLLER} && commentThread == jawataCritic.removal`],
    ['jawataChat.criticReject', `${CONTROLLER} && commentThread == jawataCritic.addition`],
    ['jawataChat.criticReject', `${CONTROLLER} && commentThread == jawataCritic.removal`],
    ['jawataChat.criticResolve', `${CONTROLLER} && commentThread == jawataCritic.comment`],
  ].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  assert.deepStrictEqual(pairs, expected);
});

test('no agent path: none of the five command ids occurs in a source file other than the host file and extension.ts', () => {
  const host = join(PACKAGES, 'vscode', 'src', 'host', 'criticComments.ts');
  const extension = join(PACKAGES, 'vscode', 'src', 'extension.ts');
  const offenders = [];
  for (const file of sourceFiles()) {
    if (file === host || file === extension) { continue; }
    const text = readFileSync(file, 'utf8');
    for (const id of Object.keys(FIVE)) {
      if (text.includes(id)) { offenders.push(`${file}: ${id}`); }
    }
  }
  assert.deepStrictEqual(offenders, []);
});

test('no executeCommand call in any source file names one of the five critic commands', () => {
  const offenders = [];
  for (const file of sourceFiles()) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/executeCommand\s*\(/g)) {
      const window = text.slice(match.index, match.index + 160);
      for (const id of Object.keys(FIVE)) {
        if (window.includes(id)) { offenders.push(`${file}: executeCommand names ${id}`); }
      }
    }
  }
  assert.deepStrictEqual(offenders, []);
});
