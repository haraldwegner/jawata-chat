// The Screens page: its heading says jawata-ide in the VS Code webview (the App keeps jawata-studio as its default), and its tab buttons take
// the editor's colours in the page's own style, so they are right on the first paint, before the palette poll.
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
const APP = path.join(repoRoot, 'packages', 'studio-screens', 'src', 'App.svelte');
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

const PAGE = { scriptUri: 'https://x.test/screens.js', cspSource: 'https://csp.test', nonce: 'NONCE42', theme: 'body { color: red; }' };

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

test('(1) App.svelte takes its heading from a title prop with the default jawata-studio, used in the h1 and the title; the literal h1 is gone', () => {
  const text = fs.readFileSync(APP, 'utf8');
  assert.match(text, /export let title\s*=\s*'jawata-studio'/, 'App.svelte has a title prop with the default jawata-studio');
  assert.ok(text.includes('<h1>{title}</h1>'), 'the h1 shows the title prop');
  assert.ok(text.includes('<title>{title}</title>'), 'the document title is the title prop');
  assert.equal(text.includes('<h1>jawata-studio</h1>'), false, 'the literal h1 is still there');
});

test("(2) screens.ts passes title: 'jawata-ide' in the props of its mount of App", () => {
  const text = fs.readFileSync(SCREENS, 'utf8');
  const mountAt = text.indexOf('mount(App');
  assert.ok(mountAt >= 0, 'screens.ts mounts App');
  assert.match(text.slice(mountAt), /props:\s*\{[^}]*title:\s*'jawata-ide'[^}]*\}/, "the props of the mount hold title: 'jawata-ide'");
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

test('(5) the built App component the webview types come from declares the title prop, so the compile of screens.ts knows title', () => {
  const built = path.join(repoRoot, 'packages', 'studio-screens', 'dist', 'src', 'App.svelte');
  assert.ok(fs.existsSync(built), 'the built App.svelte exists');
  const text = fs.readFileSync(built, 'utf8');
  assert.match(text, /export let title\s*=\s*'jawata-studio'/, 'the built App.svelte declares the title prop; if this fails, rebuild studio-screens with the row package-build-cores (npm run build --workspace packages/studio-screens)');
});
