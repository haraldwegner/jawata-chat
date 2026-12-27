// R1.2-3 (ruling 2026-12-24): the top button reads Run the marked stages (N) → chat, asks, and sends the run command once.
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
    onChanged(listener) { state.listeners.add(listener); return () => { state.listeners.delete(listener); }; },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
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
    $: (selector) => container.querySelector(selector),
    button: (label) => [...container.querySelectorAll('button')].find(b => b.textContent === label),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('R1.2-3: the top button reads Run the marked stages (N) → chat, asks, and sends the run command once', async () => {
  const snapshot = fixture('marked-three.json');
  const n = snapshot.sprints.flatMap(s => s.stages).filter(s => s.mark).length;
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    const top = v.button(`Run the marked stages (${n}) → chat`);
    assert.ok(top, 'the top button reads Run the marked stages (N) → chat');
    await v.click(top);
    assert.equal(state.commands.length, 0, 'the top button asks and sends nothing');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'run' }], 'Confirm sends the run command once');
    assert.deepEqual(state.prompts, [], 'no prompt is typed');
  } finally { v.unmount(); }
});
