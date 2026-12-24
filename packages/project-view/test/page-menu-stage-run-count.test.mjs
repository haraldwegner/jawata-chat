// R1.2-3 (ruling 2026-12-24): N, on the top button and on the menu entry, counts a stage marked while another stage is running.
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
    $$: (selector) => [...container.querySelectorAll(selector)],
    button: (label) => [...container.querySelectorAll('button')].find(b => b.textContent === label),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('R1.2-3: N on the top button and on the run entry counts a stage marked while another stage is running', async () => {
  // stage 1 runs and is marked; stage 2 is marked while it runs: two marked stages
  const snapshot = fixture('marked-two.json');
  for (const stage of snapshot.sprints[0].stages) {
    if (stage.id === '1') { stage.mark = true; stage.running = true; }
    if (stage.id === '2') { stage.mark = true; stage.running = false; }
    if (stage.id === '4') { stage.mark = false; }
  }
  const { source } = stubSource(snapshot);
  const v = await mount(source);
  try {
    assert.ok(v.button('Run the marked stages (2) → chat'), 'the top button counts both marked stages');
    const row = v.$('[data-role="stage-row"][data-stage-id="2"]');
    await v.click(row.querySelector('[data-role="stage-more"]'));
    const entry = row.querySelector('[data-role="run-marked-entry"]');
    assert.ok(entry, 'the marked stage 2 holds the run entry');
    assert.equal(entry.textContent, 'Run the marked stages (2) → chat', 'the entry counts both marked stages');
  } finally { v.unmount(); }
});
