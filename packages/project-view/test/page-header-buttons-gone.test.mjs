// T1 (R1.2-3): the header draws no "Open the file" button and no choose-plans-folder button; "Try again" is still drawn.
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

const withHeader = (plansFolder, pushState, fileNote = 'none', fileState = 'the record is kept in the plans folder') => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = plansFolder;
  snapshot.pushState = pushState;
  snapshot.fileNote = fileNote;
  snapshot.fileState = fileState;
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
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('T1: the header draws no Open the file button and no choose-plans-folder button; Try again is still drawn', async () => {
  const unreadable = await drawWith(
    withHeader(FOLDER, { state: 'not published', reason: '', commit: '', retry: false }, 'unreadable', 'the record file cannot be read'),
    { onChoosePlansFolder: chooser },
  );
  try {
    const openFile = unreadable.$$('button').filter(b => b.textContent === 'Open the file');
    assert.equal(openFile.length, 0, 'the header draws no Open the file button');
  } finally { unreadable.dispose(); }

  const noFolder = await drawWith(withHeader(null, { state: 'not published', reason: '', commit: '', retry: false }), { onChoosePlansFolder: chooser });
  try {
    assert.equal(noFolder.$('[data-role="choose-plans-folder"]'), null, 'the header draws no choose-plans-folder button');
  } finally { noFolder.dispose(); }

  const retry = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: 'x', commit: 'abc123', retry: true }), { onChoosePlansFolder: chooser });
  try {
    const tryAgain = retry.$$('button').filter(b => b.textContent === 'Try again');
    assert.equal(tryAgain.length, 1, 'Try again is still drawn once');
  } finally { retry.dispose(); }
});
