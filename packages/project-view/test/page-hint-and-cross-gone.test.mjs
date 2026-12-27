// The empty page draws no hint paragraph, and an order in work draws its row with no withdraw cross; a waiting order still draws its waits word.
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

const { ProjectPage } = await import('../dist/index.js');

const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      return Promise.resolve({ ok: true });
    },
    open() {},
  };
  return { source, state };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const orderOf = (over) => ({ id: 'o1', kind: 'IMPORT', state: 'WAITING', words: 'W', waits: '', withdrawable: false, ...over });
const withOrders = (orders) => { const s = fixture('marked-two.json'); s.orders = orders; return s; };
const rowOf = (m) => m.$('[data-role="order-row"][data-order="o1"]');

test('an empty page draws its new start-up button and no import button, and no hint paragraph', async () => {
  const m = await mount(stubSource(fixture('empty.json')).source);
  try {
    const block = m.$('[data-role="empty-start"]');
    assert.ok(block, 'the empty block is drawn');
    assert.ok(block.querySelector('[data-role="import-existing"]') === null, 'no import button is drawn on the empty page');
    assert.ok(block.querySelector('[data-role="new-startup-document"]'), 'the new start-up document button is drawn');
    assert.ok(m.$('[data-role="empty-hint"]') === null, 'no hint paragraph is drawn');
    assert.ok(!block.textContent.includes('Right-click a brainstorm document'), 'the block does not carry the hint text');
  } finally { m.unmount(); }
});

test('an order in work draws its row reading in work and no withdraw cross', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ state: 'OPEN', withdrawable: true })])).source);
  try {
    assert.ok(rowOf(m), 'the row is drawn');
    assert.match(rowOf(m).textContent, /in work/);
    assert.ok(m.$('[data-role="withdraw-order"]') === null, 'no withdraw cross is drawn');
  } finally { m.unmount(); }
});

test('a waiting order that is not withdrawable still draws its waits word', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ waits: 'no chat is open', withdrawable: false })])).source);
  try {
    assert.ok(rowOf(m), 'the row is drawn');
    assert.match(rowOf(m).textContent, /no chat is open/);
  } finally { m.unmount(); }
});
