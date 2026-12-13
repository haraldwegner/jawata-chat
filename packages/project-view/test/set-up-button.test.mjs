// The empty project page's fourth button, Set up this project: it sends the chat's /setup prompt, and only the empty page shows it.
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

const { ProjectPage, SET_UP_PROMPT, IMPORT_PROMPT, STARTUP_PROMPT } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds and records every command and prompt.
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
    prompt(text) { state.prompts.push(text); },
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
    buttonTexts: () => [...container.querySelectorAll('button')].map(b => b.textContent),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the empty page has a Set up this project button, and clicking it sends /setup and no command, while mounting sends nothing', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    const button = v.$('[data-role="set-up-project"]');
    assert.ok(button, 'the empty page shows the set-up button');
    assert.equal(button.textContent, 'Set up this project');
    assert.deepEqual(state.prompts, [], 'mounting sends no prompt');
    assert.deepEqual(state.commands, [], 'mounting sends no command');
    await v.click(button);
    assert.deepEqual(state.prompts, ['/setup']);
    assert.deepEqual(state.commands, []);
  } finally {
    v.unmount();
  }
});

test('SET_UP_PROMPT is exported, is /setup, and differs from the import and start-up prompts', () => {
  assert.equal(SET_UP_PROMPT, '/setup');
  assert.notEqual(SET_UP_PROMPT, IMPORT_PROMPT);
  assert.notEqual(SET_UP_PROMPT, STARTUP_PROMPT);
});

test('a page with sprints shows no set-up button', async () => {
  const { source } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    assert.equal(v.$('[data-role="set-up-project"]') === null, true, 'a page with sprints draws no set-up button');
  } finally {
    v.unmount();
  }
});

test('on the empty page the four buttons stand in the order Start a sprint, Import existing sprints, Set up this project, New start-up document', async () => {
  const { source } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    const labels = [...v.container.querySelectorAll('[data-role="empty-start"] button')].map(b => b.textContent).filter(text => /^(Start a sprint|Import existing sprints|Set up this project|New start-up document)/.test(text));
    assert.deepEqual(labels, ['Start a sprint', 'Import existing sprints…', 'Set up this project', 'New start-up document']);
  } finally {
    v.unmount();
  }
});
