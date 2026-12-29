// The Help screen's pictures: the screens page must let the webview load them.
// (1) the policy names an img-src with the webview's csp source, and keeps default-src none;
// (2) helpPictureUri maps /help/NN-name.png to the help folder's address and leaves every other src unchanged;
// (2d) screensPageHtml writes data-help on the root only when it is given one;
// (3) the twelve picture files the built page names exist in dist/studio-page/help.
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
const HELP_NAMES = [
  '01-add-projects.png', '02-found-projects.png', '03-workspace-card.png', '04-running-and-agent-deploy.png',
  '05-deploy-picker.png', '06-memory.png', '07-reporting.png', '08-seats-row.png', '09-settings-engine.png',
  '10-settings-agents.png', '11-settings-machine.png', '12-tray.png',
];
const STUDIO_PAGE = path.join(repoRoot, 'packages', 'vscode', 'dist', 'studio-page');

let outDir;
let page;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshelp-'));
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

const PAGE = { scriptUri: 'https://x.test/screens.js', pageScriptUri: 'p.js', pageStyleUri: 'p.css', cspSource: 'https://csp.test', nonce: 'NONCE42', theme: 'body { color: red; }' };

function cspOf(html) {
  return /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '';
}

function helpPictureUriFn() {
  assert.equal(typeof page.helpPictureUri, 'function', 'helpPictureUri is exported from screensPage.ts');
  return page.helpPictureUri;
}

test('(1) the policy holds an img-src with the csp source, and still default-src none', () => {
  const csp = cspOf(page.screensPageHtml(PAGE));
  assert.ok(csp.includes("default-src 'none'"), "the policy holds default-src 'none'");
  const img = /img-src ([^;]*)/.exec(csp);
  assert.ok(img, 'the policy holds an img-src directive');
  assert.ok(img[1].split(' ').includes('https://csp.test'), 'the img-src sources include the csp source https://csp.test');
});

test('(2a) helpPictureUri maps each /help/ picture to the help folder address, not root-relative', () => {
  const fn = helpPictureUriFn();
  for (const name of HELP_NAMES) {
    assert.equal(
      fn(`/help/${name}`, 'https://f.test/dist/studio-page/help'),
      `https://f.test/dist/studio-page/help/${name}`,
      `the picture ${name} is mapped under the help folder`,
    );
  }
});

test('(2b) helpPictureUri returns every other src unchanged', () => {
  const fn = helpPictureUriFn();
  for (const src of ['https://x.test/a.png', '/other/a.png', 'help/a.png', 'data:image/png;base64,AAAA', '']) {
    assert.equal(fn(src, 'https://f.test/dist/studio-page/help'), src, `${JSON.stringify(src)} is returned unchanged`);
  }
});

test('(2c) helpPictureUri gives no double slash when the base ends in a slash', () => {
  const fn = helpPictureUriFn();
  assert.equal(fn('/help/12-tray.png', 'https://f.test/help/'), 'https://f.test/help/12-tray.png');
});

test('(2d) screensPageHtml writes data-help on the root between data-page and data-screen, and nothing when not given', () => {
  const withHelp = page.screensPageHtml({ ...PAGE, helpUri: 'https://f.test/help', screen: 'wizard' });
  assert.ok(
    withHelp.includes('<div id="root" data-page="p.js" data-help="https://f.test/help" data-screen="wizard"></div>'),
    'the root carries data-help in the order data-page, data-help, data-screen',
  );
  const plain = page.screensPageHtml(PAGE);
  assert.ok(plain.includes('<div id="root" data-page="p.js"></div>'), 'without helpUri the root is exactly the plain one');
  assert.ok(!plain.includes('data-help'), 'without helpUri there is no data-help');
  const wizard = page.screensPageHtml({ ...PAGE, screen: 'wizard' });
  assert.ok(wizard.includes('<div id="root" data-page="p.js" data-screen="wizard"></div>'), 'with screen wizard the root is exactly the wizard one');
});

test('(3) the twelve help pictures named by the built page exist in dist/studio-page/help', (t) => {
  const built = path.join(STUDIO_PAGE, 'screens-page.js');
  if (!fs.existsSync(built)) {
    t.skip('dist/studio-page is not built; this clause did not run and is not counted as passed');
    return;
  }
  const names = new Set([...fs.readFileSync(built, 'utf8').matchAll(/\/help\/(\d\d-[a-z0-9-]+\.png)/g)].map((m) => m[1]));
  assert.equal(names.size, 12, `twelve distinct picture names in the built page (found ${names.size})`);
  for (const name of names) {
    assert.ok(fs.existsSync(path.join(STUDIO_PAGE, 'help', name)), `${name} exists in dist/studio-page/help`);
  }
});

// The rewrite runs in the webview on the real document, but packages/vscode/src/webview/screens.ts runs acquireVsCodeApi() and
// document.getElementById('root') when it is imported (its lines 28 and 29), so no plain test can load it. The rewrite is therefore a
// pure function over a stand-in container, and the wiring of screens.ts is read as text.
const SCREENS_TS = path.join(repoRoot, 'packages', 'vscode', 'src', 'webview', 'screens.ts');

function stageImage(initialSrc) {
  const attrs = initialSrc === undefined ? {} : { src: initialSrc };
  return {
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
    setAttribute: (name, value) => { attrs[name] = value; },
    src: () => attrs.src ?? null,
  };
}

function stageContainer(images) {
  return { querySelectorAll: (selector) => (selector === 'img' ? images : []) };
}

function rewriteFn() {
  assert.equal(typeof page.rewriteHelpPictures, 'function', 'rewriteHelpPictures is exported from screensPage.ts');
  return page.rewriteHelpPictures;
}

const HELP_BASE = 'https://f.test/dist/studio-page/help';

test('(4a) rewriteHelpPictures rewrites the two /help/ images, leaves the other two, and returns 2', () => {
  const rewrite = rewriteFn();
  const a = stageImage('/help/01-add-projects.png');
  const b = stageImage('/help/12-tray.png');
  const c = stageImage('https://x.test/a.png');
  const d = stageImage(undefined);
  const count = rewrite(stageContainer([a, b, c, d]), HELP_BASE);
  assert.equal(a.src(), `${HELP_BASE}/01-add-projects.png`, 'the first /help/ image is rewritten');
  assert.equal(b.src(), `${HELP_BASE}/12-tray.png`, 'the second /help/ image is rewritten');
  assert.equal(c.src(), 'https://x.test/a.png', 'the external image is untouched');
  assert.equal(d.src(), null, 'the image with no src is untouched');
  assert.equal(count, 2, 'the call returns 2');
});

test('(4b) a second call changes nothing on an image already rewritten and returns 0', () => {
  const rewrite = rewriteFn();
  const a = stageImage(`${HELP_BASE}/01-add-projects.png`);
  const count = rewrite(stageContainer([a]), HELP_BASE);
  assert.equal(a.src(), `${HELP_BASE}/01-add-projects.png`, 'the rewritten image keeps its address');
  assert.equal(count, 0, 'the second call returns 0, so the observer cannot loop');
});

test('(4c) with an empty helpBase the call changes nothing and returns 0', () => {
  const rewrite = rewriteFn();
  const a = stageImage('/help/01-add-projects.png');
  const count = rewrite(stageContainer([a]), '');
  assert.equal(a.src(), '/help/01-add-projects.png', 'the /help/ image is left as it is');
  assert.equal(count, 0, 'the call returns 0');
});

test('(5a) screens.ts imports rewriteHelpPictures from ../ui/screensPage', () => {
  const text = fs.readFileSync(SCREENS_TS, 'utf8');
  assert.match(text, /import \{[^}]*\brewriteHelpPictures\b[^}]*\} from '\.\.\/ui\/screensPage';/, 'the import names rewriteHelpPictures from ../ui/screensPage');
});

test('(5b) screens.ts reads the help address from the root dataset.help', () => {
  const text = fs.readFileSync(SCREENS_TS, 'utf8');
  assert.ok(text.includes('dataset.help'), 'the text reads dataset.help from the root');
});

test('(5c) screens.ts creates a MutationObserver on document.body with childList and subtree', () => {
  const text = fs.readFileSync(SCREENS_TS, 'utf8');
  assert.ok(text.includes('new MutationObserver('), 'the text creates a new MutationObserver');
  assert.match(text, /observe\(document\.body,\s*\{\s*childList:\s*true,\s*subtree:\s*true\s*\}\)/, 'it observes document.body with childList and subtree');
});

test('(5d) screens.ts calls rewriteHelpPictures at start and in the observer callback (at least two call sites)', () => {
  const text = fs.readFileSync(SCREENS_TS, 'utf8');
  const sites = text.split('rewriteHelpPictures(').length - 1;
  assert.ok(sites >= 2, `the text holds at least two rewriteHelpPictures( call sites (found ${sites})`);
});
