// X3 (ledger 28i-UX-12, -13, -14): the header line says only what needs him, and the "⋯" menu of an empty page holds no import entry.
// Snapshots are built from the fixtures with the fields changed here; no fixture file is edited.
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
for (const key of Object.getOwnPropertyNames(window)) {
  if (!(key in globalThis)) { try { globalThis[key] = window[key]; } catch { /* a read-only global */ } }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
after(() => window.close());

const { ProjectView } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

const FOLDER = '/home/me/jawata-plans';

/** Draws the page with the given props; the caller disposes it. */
async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const chooser = async () => null;

test('H1: a null plans folder reads exactly "⚠ No plans folder is named." and the page never says kept on this machine', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = null;
  snapshot.pushState = { state: 'not published', reason: '', commit: '' };
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ No plans folder yet');
    assert.equal(v.container.textContent.includes('kept on this machine'), false, 'the header still says the plans are kept on this machine');
  } finally { v.dispose(); }
});

test('H2: a null plans folder with a chooser draws no header menu and no Change the plans folder… entry, and without a chooser draws no menu', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = null;
  snapshot.pushState = { state: 'not published', reason: '', commit: '' };
  const withChooser = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.equal(withChooser.$('[data-role="choose-plans-folder"]'), null, 'the Choose plans folder… button is gone');
    assert.ok(withChooser.$('[data-role="header-more"]') === null, 'the header draws no menu button, with a chooser given too');
    assert.ok(withChooser.$('[data-role="change-plans-folder"]') === null, 'the change entry is no longer in the header');
  } finally { withChooser.dispose(); }
  const without = await drawWith(structuredClone(snapshot));
  try {
    assert.ok(without.$('[data-role="header-more"]') === null, 'no chooser is given and no folder is named, so no menu button');
  } finally { without.dispose(); }
});

test('H3: a named folder not published reads an empty header line, draws no Choose plans folder, and never says kept on this machine', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = FOLDER;
  snapshot.pushState = { state: 'not published', reason: '', commit: '' };
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '', 'the header line is empty for a folder whose remote the page cannot know');
    assert.ok(v.$('[data-role="choose-plans-folder"]') === null, 'no chooser button for a named folder');
    assert.equal(v.container.textContent.includes('kept on this machine'), false, 'the header still says the plans are kept on this machine');
  } finally { v.dispose(); }
});

test('H4: on the empty page with no release word there is no header menu and no import entry in it, and no Import existing sprints… button', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.releaseWordBindsTo = null;
  const v = await drawWith(snapshot);
  try {
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header menu is drawn on the empty page');
    assert.ok(v.$('[data-role="menu-import-existing"]') === null, 'no import entry in a header menu on an empty page');
    const importButtons = v.$$('button').filter(b => b.textContent === 'Import existing sprints…');
    assert.equal(importButtons.length, 0, `no Import existing sprints… button on the empty page, found ${importButtons.length}`);
  } finally { v.dispose(); }
});

test('H5: on the empty page with a release word bound the header draws no menu and no Release… entry, and the title-bar menu holds no Release… either (Release… lives on the waiting row only)', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.releaseWordBindsTo = { sprint: '28j', stage: '3' };
  const v = await drawWith(snapshot);
  try {
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header menu is drawn');
    assert.ok(v.$('[data-role="menu-release"]') === null, 'no Release… entry in the header');
    assert.ok(v.$('[data-role="menu-import-existing"]') === null, 'no import entry on an empty page');
  } finally { v.dispose(); }
  const manifest = JSON.parse(readFileSync(new URL('../../vscode/package.json', import.meta.url), 'utf8'));
  const titleEntries = manifest.contributes.menus['view/title'] ?? [];
  assert.ok(!titleEntries.some(e => e.command === 'jawataChat.releaseNow'), 'no view/title entry for jawataChat.releaseNow');
  const command = manifest.contributes.commands.find(c => c.command === 'jawataChat.releaseNow');
  assert.equal(command, undefined, 'no contributed command jawataChat.releaseNow');
});

test('H6: on a page with sprints the header draws no menu and no Import existing sprints… button (the title-bar menu holds it)', async () => {
  const snapshot = structuredClone(fixture('release-waiting.json'));
  snapshot.releaseWordBindsTo = { sprint: '28j', stage: '3' };
  assert.ok(snapshot.sprints.length > 0, 'control: the fixture holds sprints');
  const commands = [];
  const v = await drawWith(snapshot, { onCommand: (...args) => commands.push(args) });
  try {
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header menu on a page with sprints');
    assert.ok(v.$('[data-role="menu-import-existing"]') === null, 'no import entry in a header menu');
    const importButtons = v.$$('button').filter(b => b.textContent === 'Import existing sprints…');
    assert.equal(importButtons.length, 0, 'no Import existing sprints… button in the page');
    assert.equal(commands.length, 0, 'no command is sent when the page draws');
  } finally { v.dispose(); }
});
