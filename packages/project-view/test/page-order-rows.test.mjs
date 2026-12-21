// The engine's orders drawn as rows: a waiting or in-work order has a row; its cross sends withdraw_order once for a click of detail 1 or
// less (a keyboard press is detail 0, a double click's second click is detail 2 and sends nothing); no question is asked first.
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

// A stub source: it answers snapshot() with the snapshot it holds and records every command and prompt.
function stubSource(snapshot, answers = []) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set(), answers: [...answers] };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      const next = state.answers.length > 0 ? state.answers.shift() : { ok: true };
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    },
    open() {},
  };
  const notify = () => { for (const listener of [...state.listeners]) { listener(); } };
  return { source, state, notify };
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
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const orderOf = (over) => ({ id: 'o1', kind: 'IMPORT', state: 'WAITING', words: 'W', waits: '', withdrawable: false, ...over });
const withOrders = (orders) => { const s = fixture('marked-two.json'); s.orders = orders; return s; };
const rowOf = (m) => m.$('[data-role="order-row"][data-order="o1"]');
const crossOf = (m) => m.$('[data-role="withdraw-order"]');

// A click of the given detail on the cross: 1 for a mouse click, 2 for the second click of a double click, 0 for a keyboard press.
async function clickCross(m, detail) {
  await act(async () => { crossOf(m).dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail })); });
  await flush();
}

test('a waiting Import order that waits for no chat draws a row with that text and a cross', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ waits: 'no chat is open', withdrawable: true })])).source);
  try {
    assert.ok(rowOf(m), 'the row is drawn');
    assert.match(rowOf(m).textContent, /no chat is open/);
    assert.ok(crossOf(m), 'the row has a cross');
  } finally { m.unmount(); }
});

test('an order row has no title attribute, whatever words the order carries (P6)', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ words: 'the words of the order', waits: 'no chat is open', withdrawable: true })])).source);
  try {
    assert.ok(rowOf(m), 'the row is drawn');
    assert.equal(rowOf(m).hasAttribute('title'), false, 'the row has no title attribute');
  } finally { m.unmount(); }
});

test('a waiting order with no reason to wait reads waiting', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ waits: '' })])).source);
  try {
    assert.match(rowOf(m).textContent, /waiting/);
  } finally { m.unmount(); }
});

test('an order in work reads in work and has a cross when withdrawable', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ state: 'OPEN', withdrawable: true })])).source);
  try {
    assert.match(rowOf(m).textContent, /in work/);
    assert.ok(crossOf(m), 'the row has a cross');
  } finally { m.unmount(); }
});

test('a release order that cannot be withdrawn draws its row and no cross', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ kind: 'RELEASE', withdrawable: false })])).source);
  try {
    assert.ok(rowOf(m), 'the row is drawn');
    assert.equal(crossOf(m), null);
  } finally { m.unmount(); }
});

test('a used order and an ended order draw no row', async () => {
  const m = await mount(stubSource(withOrders([orderOf({ id: 'o1', state: 'USED' }), orderOf({ id: 'o2', state: 'ENDED' })])).source);
  try {
    assert.equal(m.$$('[data-role="order-row"]').length, 0);
  } finally { m.unmount(); }
});

test('with no waiting or open order the page draws no orders section', async () => {
  const m = await mount(stubSource(withOrders([])).source);
  try {
    assert.equal(m.$('[data-role="orders"]'), null);
  } finally { m.unmount(); }
});

test('a lone click on the cross sends one withdraw_order for the order', async () => {
  const stub = stubSource(withOrders([orderOf({ withdrawable: true })]));
  const m = await mount(stub.source);
  try {
    await clickCross(m, 1);
    assert.deepEqual(stub.state.commands, [{ name: 'withdraw_order', arguments: { order: 'o1' } }]);
  } finally { m.unmount(); }
});

test('a double click on the cross sends one withdraw_order, not two', async () => {
  const stub = stubSource(withOrders([orderOf({ withdrawable: true })]));
  const m = await mount(stub.source);
  try {
    await clickCross(m, 1);
    await clickCross(m, 2);
    assert.deepEqual(stub.state.commands, [{ name: 'withdraw_order', arguments: { order: 'o1' } }]);
  } finally { m.unmount(); }
});

test('a keyboard press on the cross sends one withdraw_order', async () => {
  const stub = stubSource(withOrders([orderOf({ withdrawable: true })]));
  const m = await mount(stub.source);
  try {
    await clickCross(m, 0);
    assert.deepEqual(stub.state.commands, [{ name: 'withdraw_order', arguments: { order: 'o1' } }]);
  } finally { m.unmount(); }
});

test('the row is still drawn after its cross is clicked', async () => {
  const stub = stubSource(withOrders([orderOf({ withdrawable: true })]));
  const m = await mount(stub.source);
  try {
    await clickCross(m, 1);
    assert.ok(rowOf(m), 'the row stays until the engine sends a new snapshot');
  } finally { m.unmount(); }
});
