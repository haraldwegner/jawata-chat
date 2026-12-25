// T1 (R1.2-3): an open menu closes when a new snapshot arrives.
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

test('T1: the header draws no more button and no header menu', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const props = { onCommand() {}, onOpen() {}, onChoosePlansFolder: chooser };
  const first = withHeader(FOLDER, { state: 'not published', reason: '', commit: '', retry: false });
  await act(async () => { root.render(createElement(ProjectView, { snapshot: first, ...props })); });
  try {
    assert.equal(container.querySelector('[data-role="header-more"]'), null, 'the header draws no more button');
    assert.equal(container.querySelector('[data-role="header-menu"]'), null, 'no header menu is drawn');
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
