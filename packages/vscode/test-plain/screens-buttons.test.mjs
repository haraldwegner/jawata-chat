// The Screens page: every button takes the editor's colours from the start, through one bare `button` rule in the page's own style, placed
// after the editor theme text and before the tab rules. The tab rule stays as it is.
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

let outDir;
let page;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensbuttons-'));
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

// The value of one declaration in a rule body, or undefined.
function declOf(body, prop) {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]*)`).exec(body);
  return m ? m[1].trim() : undefined;
}

// The bare `button` rule: its selectors are exactly ['button'].
function bareButtonRule(style) {
  return rulesOf(style).find((r) => r.selectors.length === 1 && r.selectors[0] === 'button');
}

// Text with every var(...) call (nested parentheses allowed) removed, so only literal values remain.
function withoutVar(value) {
  let out = value;
  let prev;
  do {
    prev = out;
    out = out.replace(/var\((?:[^()]|\([^()]*\))*\)/g, '');
  } while (out !== prev);
  return out;
}

test('(1) the page style holds a bare button rule whose background uses var(--vscode-button-secondaryBackground', () => {
  const style = styleOf(page.screensPageHtml(PAGE));
  const rule = bareButtonRule(style);
  assert.ok(rule, 'a rule with the selector button alone is in the style');
  assert.ok(
    (declOf(rule.body, 'background') ?? '').includes('var(--vscode-button-secondaryBackground'),
    'its background uses var(--vscode-button-secondaryBackground',
  );
});

test('(2) that bare button rule has a color declaration that uses var(--vscode-', () => {
  const rule = bareButtonRule(styleOf(page.screensPageHtml(PAGE)));
  assert.ok(rule, 'the bare button rule is in the style');
  assert.ok((declOf(rule.body, 'color') ?? '').includes('var(--vscode-'), 'its color uses var(--vscode-');
});

test('(3) the bare button rule comes after the editor theme text and before the button.tab rule', () => {
  const style = styleOf(page.screensPageHtml(PAGE));
  const themeAt = style.indexOf('body { color: red; }');
  const rule = bareButtonRule(style);
  const tabRule = rulesOf(style).find((r) => r.selectors.includes('button.tab'));
  assert.ok(themeAt >= 0, 'the editor theme text is in the style');
  assert.ok(rule, 'the bare button rule is in the style');
  assert.ok(tabRule, 'the button.tab rule is in the style');
  assert.ok(rule.index > themeAt, 'the bare button rule comes after the editor theme text');
  assert.ok(rule.index < tabRule.index, 'the bare button rule comes before the button.tab rule');
});

test('(4) the bare button rule background holds no literal colour outside var() fallbacks, so no browser grey can come from it', () => {
  const rule = bareButtonRule(styleOf(page.screensPageHtml(PAGE)));
  assert.ok(rule, 'the bare button rule is in the style');
  const literal = withoutVar(declOf(rule.body, 'background') ?? '');
  assert.equal(/rgb\(|#[0-9a-fA-F]{3,8}\b|\b(white|black|grey|gray|lightgrey|lightgray|silver)\b/i.test(literal), false,
    `the background has a literal colour outside var(): "${literal.trim()}"`);
});

test('(5) the button.tab rule still has the declaration background: transparent', () => {
  const tabRule = rulesOf(styleOf(page.screensPageHtml(PAGE))).find((r) => r.selectors.includes('button.tab'));
  assert.ok(tabRule, 'the button.tab rule is in the style');
  assert.equal(declOf(tabRule.body, 'background'), 'transparent');
});
