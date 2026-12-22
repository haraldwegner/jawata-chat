// The page draws no refresh arrow and no refresh mark (FX-C1, ruling P1/P2): the refresh is VS Code's refresh icon in the view's title bar.
// Snapshots are built by hand from marked-two.json (a page with sprints).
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

const { ProjectView, isProjectSnapshot } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

/** The page with the refresh key given (the key is deleted when `refresh` is undefined). */
const withRefresh = (refresh) => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  if (refresh === undefined) { delete snapshot.refresh; } else { snapshot.refresh = refresh; }
  return snapshot;
};

/** Draws the page; collects the commands and prompts it sends. The caller disposes it. */
async function drawWith(snapshot, props = {}) {
  const sent = { commands: [], prompts: [] };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const element = (s) => createElement(ProjectView, {
    snapshot: s, onCommand: c => sent.commands.push(c), onOpen() {}, ...props,
  });
  await act(async () => { root.render(element(snapshot)); });
  return {
    container, sent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    redraw: async (s) => { await act(async () => { root.render(element(s)); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the page draws no refresh arrow and no refresh mark for any refresh state', async () => {
  for (const refresh of [null, undefined, { order: 'o-1', state: 'waiting' }, { order: 'o-1', state: 'running' }]) {
    const v = await drawWith(withRefresh(refresh));
    try {
      assert.equal(v.$$('[data-role="refresh"]').length, 0, `no arrow for refresh ${JSON.stringify(refresh)}`);
      assert.equal(v.$$('[data-role="refresh-mark"]').length, 0, `no mark for refresh ${JSON.stringify(refresh)}`);
    } finally { v.dispose(); }
  }
});

test('the page header holds no standalone waiting or running word from the refresh state', async () => {
  const v = await drawWith(withRefresh({ order: 'o-1', state: 'waiting' }));
  try {
    const headerWords = v.$$('[data-role="header"] *').map(e => e.textContent.trim());
    assert.equal(headerWords.includes('waiting'), false, 'no waiting span in the header');
    assert.equal(headerWords.includes('running'), false, 'no running span in the header');
  } finally { v.dispose(); }
  const w = await drawWith(withRefresh({ order: 'o-1', state: 'running' }));
  try {
    const headerWords = w.$$('[data-role="header"] *').map(e => e.textContent.trim());
    assert.equal(headerWords.includes('running'), false, 'no running span in the header');
  } finally { w.dispose(); }
});

test('an order row of kind REFRESH is drawn in the Orders list with the name Refresh the project status and no title (P6)', async () => {
  const snapshot = withRefresh({ order: 'o-1', state: 'waiting' });
  snapshot.orders = [{ id: 'o-1', kind: 'REFRESH', state: 'OPEN', words: 'w', waits: '', withdrawable: false }];
  const v = await drawWith(snapshot);
  try {
    const rows = v.$$('[data-role="order-row"]');
    assert.equal(rows.length, 1);
    assert.ok(rows[0].textContent.startsWith('Refresh the project status'), rows[0].textContent);
    assert.equal(rows[0].hasAttribute('title'), false, 'the order row has no title attribute');
  } finally { v.dispose(); }
});

test('the guard still accepts refresh null, absent, waiting and running, and refuses done and a numeric order', () => {
  assert.equal(isProjectSnapshot(withRefresh(null)), true);
  assert.equal(isProjectSnapshot(withRefresh(undefined)), true);
  assert.equal(isProjectSnapshot(withRefresh({ order: 'o-1', state: 'waiting' })), true);
  assert.equal(isProjectSnapshot(withRefresh({ order: 'o-1', state: 'running' })), true);
  assert.equal(isProjectSnapshot(withRefresh({ order: 'o-1', state: 'done' })), false, 'state done is refused');
  assert.equal(isProjectSnapshot(withRefresh({ order: 7, state: 'waiting' })), false, 'a numeric order is refused');
  assert.equal(isProjectSnapshot(withRefresh('waiting')), false, 'a text refresh is refused');
});

test('the guard checks orderWords.REFRESH as text: a number is refused, the words as text are accepted', () => {
  const bad = withRefresh(null);
  bad.orderWords.REFRESH = 3;
  assert.equal(isProjectSnapshot(bad), false, 'REFRESH words as a number are refused');
  const good = withRefresh(null);
  good.orderWords.REFRESH = 'Ask main to bring the project status up to date';
  assert.equal(isProjectSnapshot(good), true, 'REFRESH words as text are accepted');
});
