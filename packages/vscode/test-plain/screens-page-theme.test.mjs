// The screens page's host colour rule must also apply under :root[data-theme],
// because the screens' own dark values sit under that selector and have higher
// specificity than a bare :root. Compiled on the same shape as screens-view-parts.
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
const HOST_VARIABLES = ['--screen-background', '--screen-foreground', '--screen-accent', '--screen-font', '--screen-font-size'];

let outDir;
let page;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenspagetheme-'));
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

test('(1) the host variables are set under both :root and :root[data-theme], each to a var(--vscode-...) value', () => {
  const style = styleOf(page.screensPageHtml(PAGE));
  const rule = rulesOf(style).find((r) => r.selectors.includes(':root[data-theme]'));
  assert.ok(rule, 'a rule names the selector :root[data-theme]');
  assert.ok(rule.selectors.includes(':root'), 'the same rule also names the selector :root');
  for (const name of HOST_VARIABLES) {
    assert.match(rule.body, new RegExp(`${name}:\\s*var\\(--vscode-[^)]+\\)`), `${name} is set to a var(--vscode-...) value in that rule`);
  }
});

test('(2) the host rule stands after the editor theme text in the same style, so it is the later one', () => {
  const style = styleOf(page.screensPageHtml(PAGE));
  const themeAt = style.indexOf('body { color: red; }');
  const hostRule = rulesOf(style).find((r) => r.selectors.includes(':root[data-theme]') || r.selectors.includes(':root'));
  assert.ok(themeAt >= 0, 'the editor theme text is in the style');
  assert.ok(hostRule, 'the host rule is in the style');
  assert.ok(hostRule.index > themeAt, 'the host rule comes after the editor theme text');
});

test('(3) the content security policy keeps default-src none, the nonce script and a style source', () => {
  const html = page.screensPageHtml(PAGE);
  const csp = /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '';
  assert.ok(csp.includes("default-src 'none'"), "the policy holds default-src 'none'");
  assert.match(csp, /script-src 'nonce-NONCE42'/, 'script-src is the nonce');
  assert.match(csp, /style-src /, 'the policy holds a style-src');
});
