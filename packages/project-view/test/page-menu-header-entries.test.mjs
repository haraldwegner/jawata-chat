// T1 (R1.2-3): the header menu holds open-plans-folder, change-plans-folder and open-workflow-file, each with its mouseover.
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
const chooser = async () => null;

const withHeader = (plansFolder, pushState) => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = plansFolder;
  snapshot.pushState = pushState;
  snapshot.fileNote = 'none';
  snapshot.fileState = 'the record is kept in the plans folder';
  return snapshot;
};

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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('T1: the header menu holds the entries open-plans-folder, change-plans-folder and open-workflow-file, each with its mouseover', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '', retry: false }), { onChoosePlansFolder: chooser });
  try {
    const more = v.$('[data-role="header-more"]');
    assert.ok(more, 'the header draws a more button (data-role header-more)');
    assert.equal(more.title, 'Open the plans folder · Change the plans folder… · Open the workflow file', 'the more button carries the header mouseover');
    await act(async () => { more.click(); });
    const entry = (role) => v.$(`[data-role="${role}"]`);
    assert.ok(entry('open-plans-folder'), 'the header menu holds open-plans-folder');
    assert.equal(entry('open-plans-folder')?.title, 'Opens the plans folder.', 'open-plans-folder has its mouseover');
    assert.ok(entry('change-plans-folder'), 'the header menu holds change-plans-folder');
    assert.equal(entry('change-plans-folder')?.title, 'Choose another folder for the plans. Documents already written stay where they are.', 'change-plans-folder has its mouseover');
    assert.ok(entry('open-workflow-file'), 'the header menu holds open-workflow-file');
    assert.equal(entry('open-workflow-file')?.title, 'Opens the record file so you can read what is wrong.', 'open-workflow-file has its mouseover');
  } finally { v.dispose(); }
});
