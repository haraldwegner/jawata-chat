// The screens page shows five tabs with the React copy of @jawata/screens; the others are the studio's own Svelte screens, drawn by
// the studio's built page (dist/studio-page). The studio's App, its seven tabs and its hostScreens prop are the studio's source and
// are tested there (jawata-studio src/lib/hostData.test.mjs, src/lib/svelteScreensKept.test.mjs). Read as text, no host needed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const vscodeRoot = path.resolve(here, '..');
const readText = (file) => fs.readFileSync(file, 'utf8');
const screens = () => readText(path.join(vscodeRoot, 'src', 'webview', 'screens.ts'));
const pkg = () => JSON.parse(readText(path.join(vscodeRoot, 'package.json')));
const bundle = () => readText(path.join(vscodeRoot, 'dist', 'screens-webview.js'));
const studioPage = () => readText(path.join(vscodeRoot, 'dist', 'studio-page', 'screens-page.js'));

describe('the screens page asks the React copy for its tabs', () => {
  it('imports mountScreen from @jawata/screens and passes hostScreens in the host data for the studio App', () => {
    const text = screens();
    assert.ok(text.includes("import { mountScreen } from '@jawata/screens'"), 'screens.ts imports mountScreen');
    const line = text.split('\n').find((l) => l.includes('jawataScreensHost =')) ?? '';
    assert.ok(/\{[^}]*\bhostScreens\b/.test(line), 'window.jawataScreensHost is given hostScreens');
  });

  it('holds exactly the four lines of the tabs, each once, and a screenAction helper that mounts and unmounts', () => {
    const text = screens();
    const lines = [
      "memory: screenAction('memory'),",
      "field: screenAction('reporting'),",
      "seats: screenAction('seats'),",
      "workflow: screenAction('workflow'),",
    ];
    for (const line of lines) {
      const count = text.split(line).length - 1;
      assert.equal(count, 1, `${line} is in screens.ts once`);
    }
    assert.ok(text.includes('screenAction('), 'screens.ts has the screenAction helper');
    assert.ok(text.includes('mountScreen('), 'the helper mounts the React screen');
    assert.ok(text.includes('.unmount()'), 'the helper unmounts the React screen');
  });
});

describe('the extension depends on @jawata/screens', () => {
  it('lists @jawata/screens under dependencies', () => {
    assert.ok(Object.prototype.hasOwnProperty.call(pkg().dependencies ?? {}, '@jawata/screens'), 'packages/vscode/package.json lists @jawata/screens');
  });
});

describe('the built bridge holds the React copy, and the studio page holds the Svelte App', () => {
  it('the bridge bundle contains the React copy and no Svelte App; the studio page contains the dashboard section', () => {
    const text = bundle();
    assert.ok(text.includes('jawata has no screen named'), 'the React copy\'s mount is in the bridge bundle');
    assert.equal(text.includes('dashboard-main'), false, 'the bridge bundle holds no copy of the Svelte App');
    assert.ok(studioPage().includes('dashboard-main'), 'the studio page holds the Svelte App');
  });
});
