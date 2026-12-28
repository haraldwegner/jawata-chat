import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// C1 (28i 3.7r): only the two places that ask the engine for words may ask.
// A file outside the allowed set that names completeWords or completePhrase fails
// this test and the failure message names it.

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const IDENTS = ['completeWords', 'completePhrase'];

// The chat input asks (InputArea.tsx), the comment field asks (vscode extension and
// its comment-completion provider). The chat-core and acp-contract files only pass
// the call on or define it; view.ts defines the intent names.
const ALLOWED = new Set([
  'packages/chat-view/src/InputArea.tsx',
  'packages/vscode/src/extension.ts',
  'packages/vscode/src/host/commentCompletion.ts',
  'packages/vscode/src/host/commentCompletionProvider.ts',
  'packages/chat-core/src/chat-controller.ts',
  'packages/chat-core/src/session-manager.ts',
  'packages/chat-core/src/session-types.ts',
  'packages/chat-core/src/view.ts',
  'packages/acp-contract/src/level1.ts',
]);

const SKIP = new Set(['node_modules', 'dist', 'out', 'test', 'test-plain', 'test-visual']);
const EXT = /\.(ts|tsx|js|mjs|cjs|jsx)$/;

function walk(dir, files) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, files);
    else if (EXT.test(name)) files.push(full);
  }
  return files;
}

function sourceFiles() {
  const out = [];
  const pkgs = join(root, 'packages');
  for (const pkg of readdirSync(pkgs)) {
    const src = join(pkgs, pkg, 'src');
    try {
      if (statSync(src).isDirectory()) walk(src, out);
    } catch {
      // a package without src
    }
  }
  return out;
}

test('no source file outside the allowed set asks for words: only the chat input and the comment field ask', () => {
  const files = sourceFiles();
  const rel = (f) => relative(root, f).split(sep).join('/');
  const scanned = files.map(rel);
  // the scan must have seen the chat input, or the test proves nothing
  assert.ok(scanned.includes('packages/chat-view/src/InputArea.tsx'), 'the scan did not reach packages/chat-view/src/InputArea.tsx');
  const offenders = [];
  for (const f of files) {
    const r = rel(f);
    if (ALLOWED.has(r)) continue;
    const text = readFileSync(f, 'utf8');
    for (const id of IDENTS) {
      if (text.includes(id)) {
        offenders.push(`${r} (${id})`);
        break;
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `a file outside the allowed set names completeWords or completePhrase, so it asks for words: ${offenders.join(', ')}`,
  );
});
