// 28l S11 W3: the installation wizard's entry in VS Code, on its own: no vscode host, no network. The package.json, the extension
// sources and the webview source are read as text or JSON; the screens page (src/ui/screensPage.ts) is compiled on its own with the
// package's TypeScript compiler into a fresh folder, the way screens-view-parts.test.mjs compiles it.
import { after, before, test } from 'node:test';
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
const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
const extensionTs = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');
const providerTs = fs.readFileSync(path.join(pkgRoot, 'src', 'ui', 'ScreensViewProvider.ts'), 'utf8');
const pageTs = fs.readFileSync(path.join(pkgRoot, 'src', 'ui', 'screensPage.ts'), 'utf8');
const webviewScreens = fs.readFileSync(path.join(pkgRoot, 'src', 'webview', 'screens.ts'), 'utf8');

let screensPageHtml;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizardentry-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'ui', 'screensPage.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  const page = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'ui', 'screensPage.js')).href);
  screensPageHtml = page.screensPageHtml;
});

after(() => {
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

// The menus and views are read the way VS Code reads them: a view list per container, a menu list per menu id.
const allViews = () => Object.values(pkg.contributes.views ?? {}).flat();
const allMenuEntries = () => Object.values(pkg.contributes.menus ?? {}).flat();

test('package.json declares the setting jawataChat.wizard as a boolean with default false', () => {
  const props = pkg.contributes.configuration.properties ?? {};
  assert.equal(props['jawataChat.wizard']?.type, 'boolean');
  assert.equal(props['jawataChat.wizard']?.default, false);
});

test('views.explorer holds jawataChat.wizard gated by config.jawataChat.wizard, and jawataChat.screens keeps its own gate', () => {
  const explorer = pkg.contributes.views.explorer;
  const wizard = explorer.find((v) => v.id === 'jawataChat.wizard');
  assert.ok(wizard, 'a view with id jawataChat.wizard is declared in views.explorer');
  assert.equal(wizard.when, 'config.jawataChat.wizard');
  const screens = explorer.find((v) => v.id === 'jawataChat.screens');
  assert.equal(screens?.when, 'config.jawataChat.screens');
  assert.ok(allViews().length > 0);
});

test('contributes.commands holds jawataChat.openWizard titled Agents and languages…', () => {
  const cmd = pkg.contributes.commands.find((c) => c.command === 'jawataChat.openWizard');
  assert.ok(cmd, 'the command jawataChat.openWizard is declared');
  assert.equal(cmd.title, 'Agents and languages…');
});

test('menus.commandPalette holds jawataChat.openWizard, and every menu entry naming it has a when containing config.jawataChat.wizard', () => {
  const palette = pkg.contributes.menus.commandPalette ?? [];
  assert.ok(palette.some((e) => e.command === 'jawataChat.openWizard'), 'commandPalette names jawataChat.openWizard');
  const named = allMenuEntries().filter((e) => e.command === 'jawataChat.openWizard');
  assert.ok(named.length >= 2, 'the command is named in more than one menu');
  for (const entry of named) {
    assert.ok(typeof entry.when === 'string' && entry.when.includes('config.jawataChat.wizard'),
      `a menu entry for jawataChat.openWizard has a when containing config.jawataChat.wizard, got ${JSON.stringify(entry.when)}`);
  }
});

test('screensPageHtml without a screen keeps the root exactly as before, and with screen wizard the root carries data-screen', () => {
  const base = { scriptUri: 'x.js', pageScriptUri: 'p.js', pageStyleUri: 'p.css', cspSource: 'c', nonce: 'n', theme: 'dark' };
  const plain = screensPageHtml(base);
  assert.ok(plain.includes('<div id="root" data-page="p.js"></div>'), 'the plain page has the root <div id="root" data-page="p.js"></div>');
  assert.ok(!plain.includes('data-screen'), 'the plain page has no data-screen attribute');
  const wizard = screensPageHtml({ ...base, screen: 'wizard' });
  assert.ok(wizard.includes('<div id="root" data-page="p.js" data-screen="wizard"></div>'), 'the wizard page has the root <div id="root" data-page="p.js" data-screen="wizard"></div>');
});

test('ScreensViewProvider passes its screen to screensPageHtml and its constructor takes the screen as an optional third parameter', () => {
  assert.match(providerTs, /screen\?: string/, 'the constructor takes screen?: string');
  assert.match(providerTs, /screensPageHtml\(\{[^}]*\bscreen\b/, 'resolveWebviewView passes screen to screensPageHtml');
});

test('the webview script gives the wizard flag of its root to the startup choice, which mounts the wizard before it asks for a problem or loads the studio page', () => {
  const at = webviewScreens.indexOf("dataset.screen === 'wizard'");
  const app = webviewScreens.indexOf('loadStudioPage(null)');
  assert.ok(at >= 0, "the script tests root.dataset.screen === 'wizard'");
  assert.ok(app >= 0, 'the script still loads the studio page for the App');
  // the order is no longer the order of the text: screens.ts defines mountApp first and gives the wizard flag to startScreens, which mounts the wizard before it asks the startup problem or mounts the App (screensStart.ts, tested by screens-startup.test.mjs)
  assert.match(webviewScreens, /startScreens\(\{\s*wizard: root\.dataset\.screen === 'wizard'/, 'the wizard flag of the root is the first thing the startup choice is given');
  assert.ok(webviewScreens.includes("mountScreen(root, host.port, 'wizard')"), "the wizard is mounted by mountScreen(root, host.port, 'wizard')");
});

test('extension.ts registers the jawataChat.wizard view with a ScreensViewProvider given wizard, and the command that focuses it', () => {
  assert.match(extensionTs, /'jawataChat\.wizard'[\s\S]*new ScreensViewProvider\(context\.extensionUri, screensSeen, 'wizard'\)/,
    "the view jawataChat.wizard is registered with new ScreensViewProvider(context.extensionUri, screensSeen, 'wizard')");
  assert.match(extensionTs, /'jawataChat\.openWizard'[\s\S]*executeCommand\('jawataChat\.wizard\.focus'\)/,
    "the command jawataChat.openWizard runs executeCommand('jawataChat.wizard.focus')");
});

test('none of the four wizard source files asks which editor it runs in', () => {
  for (const [name, text] of [['extension.ts', extensionTs], ['ScreensViewProvider.ts', providerTs], ['screensPage.ts', pageTs], ['webview/screens.ts', webviewScreens]]) {
    for (const probe of ['env.appName', 'env.uriScheme', 'env.appHost']) {
      assert.ok(!text.includes(probe), `${name} does not contain ${probe}`);
    }
  }
});
