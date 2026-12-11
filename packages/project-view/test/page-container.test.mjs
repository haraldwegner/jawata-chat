// The project page holds the snapshot: it reads on mount, reads once more after each change news (coalesced), and handles failure and mismatch.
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

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const snapshot = fixture('stages-28h-bugfixes.json');

// A stub source: each snapshot() call is held until the test answers it; the stub counts the calls and the listeners.
function stubSource() {
  const state = { calls: 0, listeners: new Set(), pending: [] };
  const source = {
    snapshot() {
      state.calls++;
      return new Promise((resolve, reject) => { state.pending.push({ resolve, reject }); });
    },
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command: async () => ({ ok: true }),
    prompt() {},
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
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

async function answer(pending, value, reject = false) {
  await act(async () => { if (reject) { pending.reject(value); } else { pending.resolve(value); } });
}

test('mounting shows Reading the project, then the page of the snapshot once it resolves', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    assert.match(v.text(), /Reading the project/);
    await answer(state.pending[0], snapshot);
    assert.equal(v.$$('[data-role="stage-row"]').length, 14, 'the page of the fixture is drawn, with its 14 stage rows');
    assert.doesNotMatch(v.text(), /Reading the project/);
  } finally { v.unmount(); }
});

test('five change notifications during one pending read make exactly one more read after it', async () => {
  const { source, state, notify } = stubSource();
  const v = await mount(source);
  try {
    assert.equal(state.calls, 1, 'the mount asks once');
    for (let i = 0; i < 5; i++) { notify(); }
    await answer(state.pending[0], snapshot);
    assert.equal(state.calls, 2, 'the five notifications coalesce into one further read');
    await answer(state.pending[1], snapshot);
    assert.equal(state.calls, 2, 'no read follows once the coalesced one is answered');
  } finally { v.unmount(); }
});

test('a change notification after the read finished makes one read', async () => {
  const { source, state, notify } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], snapshot);
    notify();
    assert.equal(state.calls, 2, 'one notification after the read asks once more');
    await answer(state.pending[1], snapshot);
  } finally { v.unmount(); }
});

test('unmounting removes the listener, and an answer that arrives after it changes nothing and throws nothing', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  assert.equal(state.listeners.size, 1, 'the page listens while it is mounted');
  v.unmount();
  assert.equal(state.listeners.size, 0, 'the listener is removed on unmount');
  await answer(state.pending[0], snapshot);
  assert.equal(state.calls, 1, 'no read follows an answer that arrives after unmount');
});

test('a format 2 snapshot shows the mismatch text with the number 2 and no page', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], { ...snapshot, format: 2 });
    assert.match(v.text(), /The page and the engine disagree on the snapshot format/);
    assert.match(v.text(), /2/);
    assert.equal(v.$$('[data-role="stage-row"]').length, 0, 'nothing else is drawn');
  } finally { v.unmount(); }
});

test('a rejected read shows the failure with the reason, and Try again reads once more and then shows the page', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], new Error('the engine said no'), true);
    assert.match(v.text(), /The project could not be read/);
    assert.match(v.text(), /the engine said no/);
    const button = v.$$('button').find(b => b.textContent === 'Try again');
    assert.ok(button, 'a Try again button is drawn');
    await act(async () => { button.click(); });
    assert.equal(state.calls, 2, 'Try again reads once more');
    await answer(state.pending[1], snapshot);
    assert.equal(v.$$('[data-role="stage-row"]').length, 14, 'after the retry the page is shown');
  } finally { v.unmount(); }
});

test('an object that is not a snapshot shows the failure text', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], { format: 1 });
    assert.match(v.text(), /The project could not be read/);
    assert.equal(v.$$('[data-role="stage-row"]').length, 0);
  } finally { v.unmount(); }
});
