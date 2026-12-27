// TASK 1 (28i R1.2 ruling 7): an order of kind SETUP is drawn as an order row in work when it is open, and as one waiting when it waits.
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

const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

async function shown(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('an open SETUP order draws the order row reading Set up this project in work', async () => {
  const snap = fixture('empty.json');
  snap.orders = [{ id: 's1', kind: 'SETUP', state: 'OPEN', words: 'WORDS', waits: '', withdrawable: true }];
  const v = await shown(snap);
  try {
    const row = v.$('[data-role="order-row"][data-order="s1"]');
    assert.ok(row, 'the SETUP order is drawn as an order row');
    assert.equal(row.textContent.trim(), 'Set up this project in work', 'the row reads Set up this project in work');
  } finally { v.dispose(); }
});

test('a waiting SETUP order draws the order row reading Set up this project waiting', async () => {
  const snap = fixture('empty.json');
  snap.orders = [{ id: 's2', kind: 'SETUP', state: 'WAITING', words: 'WORDS', waits: '', withdrawable: true }];
  const v = await shown(snap);
  try {
    const row = v.$('[data-role="order-row"][data-order="s2"]');
    assert.ok(row, 'the waiting SETUP order is drawn as an order row');
    assert.equal(row.textContent.trim(), 'Set up this project waiting', 'the row reads Set up this project waiting');
  } finally { v.dispose(); }
});
