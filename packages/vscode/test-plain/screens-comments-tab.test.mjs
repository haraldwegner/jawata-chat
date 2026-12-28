// The screens page shows a fifth tab, Comments, drawn by the React copy of @jawata/screens when the host passes a function for it. The
// studio's App shows no such tab when no function is passed, and keeps its seven. Read as text, no host and no built bundle needed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const vscodeRoot = path.resolve(here, '..');
const repoRoot = path.resolve(vscodeRoot, '..', '..');
const readText = (file) => fs.readFileSync(file, 'utf8');
const app = () => readText(path.join(repoRoot, 'packages', 'studio-screens', 'src', 'App.svelte'));
const screens = () => readText(path.join(vscodeRoot, 'src', 'webview', 'screens.ts'));

/** The line of the text that contains the marker. */
const lineWith = (text, marker) => text.split('\n').find((line) => line.includes(marker)) ?? '';

describe('App.svelte draws the comments tab through the host branch only', () => {
  it('(1) holds the host branch of comments, and before the next else or end of the branch it uses use:hostMount for comments', () => {
    const text = app();
    const hostBranch = "{:else if currentView === 'comments' && hostScreens.comments}";
    const at = text.indexOf(hostBranch);
    assert.ok(at >= 0, 'App.svelte has the host branch of comments');
    const rest = text.slice(at + hostBranch.length);
    const stops = ['{:else', '{/if}'].map((s) => rest.indexOf(s)).filter((i) => i >= 0);
    const body = rest.slice(0, Math.min(...stops));
    assert.ok(body.includes("use:hostMount={'comments'}"), "the host branch of comments holds use:hostMount={'comments'}");
  });

  it('(2) holds no Svelte branch for comments, because the tab has no Svelte copy', () => {
    assert.equal(app().includes("{:else if currentView === 'comments'}"), false);
  });

  it('(3) shows the comments tab button only inside an if on hostScreens.comments that sets currentView to comments', () => {
    const text = app();
    const open = text.indexOf('{#if hostScreens.comments}');
    assert.ok(open >= 0, 'the comments tab button sits inside {#if hostScreens.comments}');
    const close = text.indexOf('{/if}', open);
    assert.ok(close > open, 'that if block ends with {/if}');
    const block = text.slice(open, close);
    assert.ok(block.includes("currentView = 'comments'"), 'the block holds the button that sets currentView to comments');
  });

  it('(4) the declaration of the hostScreens prop and the hostMount function each name "comments"', () => {
    const text = app();
    assert.ok(lineWith(text, 'export let hostScreens').includes('"comments"'), 'the hostScreens prop names "comments"');
    assert.ok(lineWith(text, 'function hostMount(').includes('"comments"'), 'the function hostMount names "comments"');
  });

  it('(5) the currentView declaration names "comments"', () => {
    assert.ok(lineWith(app(), 'let currentView').includes('"comments"'), 'the currentView declaration names "comments"');
  });
});

describe('the extension webview passes the comments function to the page', () => {
  it('(6) webview/screens.ts holds the line comments: screenAction(\'comments\'), exactly once', () => {
    const count = screens().split("comments: screenAction('comments'),").length - 1;
    assert.equal(count, 1);
  });
});
