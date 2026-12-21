// The empty page by Decision 2: its buttons and its one hint line, drawn through ProjectView on the engine's fixtures.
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
const buttonTexts = (v) => v.$$('button').map(b => b.textContent);

test('empty page with no plans folder and a chooser draws exactly the three buttons', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = null;
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.deepEqual(new Set(buttonTexts(v)), new Set(['Choose plans folder…', 'Import existing sprints…', 'New start-up document']));
    assert.equal(buttonTexts(v).length, 3);
  } finally { v.dispose(); }
});

test('empty page with a named plans folder and a chooser draws exactly the two start buttons', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = '/home/me/jawata-plans';
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.deepEqual(buttonTexts(v), ['Import existing sprints…', 'New start-up document']);
  } finally { v.dispose(); }
});

test('empty page holds the one hint line in empty-hint', async () => {
  const v = await drawWith(fixture('empty.json'));
  try {
    assert.equal(v.$('[data-role="empty-hint"]').textContent, 'Right-click a brainstorm document and choose Start a sprint');
  } finally { v.dispose(); }
});

test('a page with sprints holds no empty-hint', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    assert.equal(v.$('[data-role="empty-hint"]'), null);
  } finally { v.dispose(); }
});
