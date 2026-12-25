// The screens page shows four tabs with the React copy of @jawata/screens, and the three others stay Svelte. The studio's App keeps
// every Svelte tab and takes one optional prop, hostScreens, for a host that shows its own copy of a tab. Read as text, no host needed.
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
const pkg = () => JSON.parse(readText(path.join(vscodeRoot, 'package.json')));
const bundle = () => readText(path.join(vscodeRoot, 'dist', 'screens-webview.js'));

const TABS = ['dashboard', 'memory', 'field', 'seats', 'workflow', 'settings', 'help'];
const HOST_TABS = ['memory', 'field', 'seats', 'workflow'];
const SVELTE_SCREENS = ['<MemoryView', '<FieldView', '<SeatsView', '<WorkflowView', '<RuntimeSettings', '<HelpView'];

describe('the studio App keeps its seven tabs and its Svelte screens', () => {
  it('still holds each of the seven tabs, its Svelte screen and the dashboard branch', () => {
    const text = app();
    for (const tab of TABS) {
      assert.ok(text.includes(`currentView = '${tab}'`), `the tab button ${tab} is in App.svelte`);
    }
    for (const screen of SVELTE_SCREENS) {
      assert.ok(text.includes(screen), `App.svelte still renders ${screen}`);
    }
    assert.ok(text.includes("{#if currentView === 'dashboard'}"), 'the dashboard branch is still there');
  });
});

describe('App.svelte takes the optional hostScreens prop and checks it before each Svelte branch', () => {
  it('declares export let hostScreens', () => {
    assert.ok(app().includes('export let hostScreens'), 'App.svelte declares the prop hostScreens');
  });

  it('puts a host branch before the Svelte branch of each of the four tabs, and the host branch uses use:hostMount', () => {
    const text = app();
    for (const name of HOST_TABS) {
      const hostBranch = `{:else if currentView === '${name}' && hostScreens.${name}}`;
      const svelteBranch = `{:else if currentView === '${name}'}`;
      const hostAt = text.indexOf(hostBranch);
      const svelteAt = text.indexOf(svelteBranch);
      assert.ok(hostAt >= 0, `App.svelte has the host branch of ${name}`);
      assert.ok(svelteAt >= 0, `App.svelte has the Svelte branch of ${name}`);
      assert.ok(hostAt < svelteAt, `the host branch of ${name} comes before its Svelte branch`);
      const hostBody = text.slice(hostAt, svelteAt);
      assert.ok(hostBody.includes(`use:hostMount={'${name}'}`), `the host branch of ${name} uses use:hostMount`);
    }
  });
});

describe('the screens page asks the React copy for the four tabs', () => {
  it('imports mountScreen from @jawata/screens and passes hostScreens to the mounted App', () => {
    const text = screens();
    assert.ok(text.includes("import { mountScreen } from '@jawata/screens'"), 'screens.ts imports mountScreen');
    assert.ok(/mount\(App,\s*\{[^}]*hostScreens/.test(text), 'mount(App, ...) passes hostScreens in its props');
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

describe('the built screens page bundle holds the React copy and the Svelte App', () => {
  it('contains the React copy\'s unknown-screen text and the Svelte App\'s dashboard-main section', () => {
    const text = bundle();
    assert.ok(text.includes('jawata has no screen named'), 'the React copy\'s mount is in the bundle');
    assert.ok(text.includes('dashboard-main'), 'the Svelte App is still in the bundle');
  });
});
