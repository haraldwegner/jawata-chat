// The screens page shows a fifth tab, Comments, drawn by the React copy of @jawata/screens when the host passes a function for it.
// The studio's App, whose source is the studio's (jawata-studio src/App.svelte, tested there by src/lib/hostData.test.mjs), draws
// the tab only when that function is passed. Here: the bridge passes it. Read as text, no host and no built bundle needed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const vscodeRoot = path.resolve(here, '..');
const screens = () => fs.readFileSync(path.join(vscodeRoot, 'src', 'webview', 'screens.ts'), 'utf8');

describe('the extension webview passes the comments function to the page', () => {
  it('(6) webview/screens.ts holds the line comments: screenAction(\'comments\'), exactly once', () => {
    const count = screens().split("comments: screenAction('comments'),").length - 1;
    assert.equal(count, 1);
  });

  it('(7) the host data put on the page carries hostScreens, so the studio App gets the comments function', () => {
    const line = screens().split('\n').find((l) => l.includes('jawataScreensHost =')) ?? '';
    assert.ok(/\{[^}]*\bhostScreens\b/.test(line), 'window.jawataScreensHost is given hostScreens');
  });
});
