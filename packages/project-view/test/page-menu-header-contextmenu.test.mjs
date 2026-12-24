// T1 (R1.2-3): a right click on the header row opens the header menu, and the browser's own menu is prevented.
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

test('T1: a right click on the header row opens a pop-up menu and its default is prevented', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '', retry: false }), { onChoosePlansFolder: chooser });
  try {
    const header = v.$('[data-role="header"]');
    assert.ok(header, 'the page draws the header row (data-role header)');
    const event = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await act(async () => { header.dispatchEvent(event); });
    assert.equal(event.defaultPrevented, true, 'the right click on the header row prevents the browser menu');
    assert.ok(v.$('[data-role="header-menu"]'), 'the right click opens the header menu');
  } finally { v.dispose(); }
});
