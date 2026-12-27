// The empty project page draws the Set up this project → chat button first (28i R1.2 ruling 7); its old premise, that no set-up entry is drawn, is gone.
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
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

function stubSource(snapshot) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set() };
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
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the empty page draws the Set up this project → chat button first', async () => {
  const { source } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    const first = v.container.querySelector('[data-role="empty-start"] button');
    assert.ok(first, 'the empty start holds a button');
    assert.equal(first.getAttribute('data-role'), 'set-up-project', 'the first button is the set-up button');
    assert.equal(first.textContent, 'Set up this project → chat', 'the button reads Set up this project → chat');
  } finally {
    v.unmount();
  }
});
