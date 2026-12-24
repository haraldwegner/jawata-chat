// R1.2-3 (ruling 2026-12-24): the menu of a marked stage row holds Run the marked stages (N) → chat with its mouseover; the menu of an
// unmarked row does not; choosing it asks once and then sends the run command, as the top button does.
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
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('R1.2-3: a marked row menu holds run-marked-entry with N and its mouseover, an unmarked row menu does not, and choosing it asks once and sends run like the top button', async () => {
  const snapshot = fixture('marked-two.json');
  const n = snapshot.sprints.flatMap(s => s.stages).filter(s => s.mark).length;
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    const rows = v.$$('[data-role="stage-row"]');
    const marked = rows.find(r => r.getAttribute('data-marked') === 'true');
    const unmarked = rows.find(r => r.getAttribute('data-marked') === null);
    assert.ok(marked && unmarked, 'the fixture holds a marked and an unmarked stage row');

    await v.click(unmarked.querySelector('[data-role="stage-more"]'));
    assert.ok(unmarked.querySelector('[data-role="run-marked-entry"]') === null, 'an unmarked row menu holds no run entry');
    await v.click(marked.querySelector('[data-role="stage-more"]'));
    const entry = marked.querySelector('[data-role="run-marked-entry"]');
    assert.ok(entry, 'a marked row menu holds the run entry');
    assert.equal(entry.textContent, `Run the marked stages (${n}) → chat`);
    assert.equal(entry.title, 'Starts the work on the ' + n + ' marked stages, once, in the chat. A stage you mark while it runs joins that run. Asks once more before it does.');

    await v.click(entry);
    assert.equal(state.commands.length, 0, 'the click asks and sends nothing');
    assert.ok(v.$('[data-role="confirm-question"]'), 'the click opens the question');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'run' }], 'Confirm sends the run command once');
    assert.deepEqual(state.prompts, [], 'no prompt is typed');
  } finally { v.unmount(); }
});
