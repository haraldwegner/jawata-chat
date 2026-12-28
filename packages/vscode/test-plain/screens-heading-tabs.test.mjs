// The Screens page: its heading says jawata-ide in the VS Code webview (the studio's App keeps jawata-studio as its default; the studio
// tests that default in src/lib/hostData.test.mjs), and its tab buttons take the editor's colours in the page's own style, so they are
// right on the first paint, before the palette poll.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc', { paths: [repoRoot] });
const SOURCES = [path.join(repoRoot, 'packages', 'vscode', 'src', 'ui', 'screensPage.ts')];
const SCREENS = path.join(repoRoot, 'packages', 'vscode', 'src', 'webview', 'screens.ts');

let outDir;
let page;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshead-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, ...SOURCES,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  page = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'ui', 'screensPage.js')).href);
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

const PAGE = { scriptUri: 'https://x.test/screens.js', pageScriptUri: 'https://x.test/screens-page.js', pageStyleUri: 'https://x.test/screens-page.css', cspSource: 'https://csp.test', nonce: 'NONCE42', theme: 'body { color: red; }' };

function styleOf(html) {
  return /<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
}

// Every rule of the style as { selectors, body, index }.
function rulesOf(style) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(style))) {
    out.push({ selectors: m[1].split(',').map((s) => s.trim()), body: m[2], index: m.index });
  }
  return out;
}

test("(2) screens.ts passes title: 'jawata-ide' in the host data it puts on the page for the studio's App", () => {
  const text = fs.readFileSync(SCREENS, 'utf8');
  const line = text.split('\n').find((l) => l.includes('jawataScreensHost =')) ?? '';
  assert.match(line, /\{[^}]*title:\s*'jawata-ide'[^}]*\}/, "window.jawataScreensHost holds title: 'jawata-ide'");
});

test('(3) the page style has a button.tab rule with a --vscode- colour, after the editor theme text', () => {
  const style = styleOf(page.screensPageHtml(PAGE));
  const themeAt = style.indexOf('body { color: red; }');
  const tabRule = rulesOf(style).find((r) => r.selectors.includes('button.tab') && /var\(--vscode-/.test(r.body));
  assert.ok(themeAt >= 0, 'the editor theme text is in the style');
  assert.ok(tabRule, 'a button.tab rule takes a var(--vscode-...) colour');
  assert.ok(tabRule.index > themeAt, 'the tab rule comes after the editor theme text');
});

test('(4) the page html still carries the editor theme css it was given', () => {
  const style = styleOf(page.screensPageHtml(PAGE));
  assert.ok(style.includes(PAGE.theme), 'the theme css is in the style');
});
