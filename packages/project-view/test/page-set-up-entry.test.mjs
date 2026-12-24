// TASK 1 (28i R1.2 ruling 7): the empty page's first entry, Set up this project → chat: its title, its says line, its place before the two
// start buttons, and its ask, which sends give_order SETUP with an empty subject once, on Confirm only.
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

const SETUP_TITLE = 'Asks jawata in the chat to establish what this project is: its stack, its build, its source folders and the command that says it is green. It writes jawata-project.md at the project\'s root. Sends the /setup command to the chat; nothing here changes until that is done.';
const SAYS = 'Says what the project is and how it is built, once.';

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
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

test('the empty page draws Set up this project → chat first, its title, and its says line under it, before the two start buttons', async () => {
  const { source } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    const buttons = v.$$('[data-role="empty-start"] button');
    const setUp = v.$('[data-role="set-up-project"]');
    assert.ok(setUp, 'the set-up button is drawn');
    assert.equal(buttons[0], setUp, 'the set-up button is the first button of the empty start');
    assert.equal(setUp.textContent, 'Set up this project → chat', 'the button reads Set up this project → chat');
    assert.equal(setUp.getAttribute('title'), SETUP_TITLE, 'the button carries the frame\'s sentence as its mouseover');
    const says = v.$('[data-role="set-up-says"]');
    assert.ok(says, 'the says line is drawn');
    assert.equal(says.textContent, SAYS, 'the says line reads the frame\'s words');
    assert.ok((setUp.compareDocumentPosition(says) & 4) !== 0, 'the says line comes under the button');
    const imp = v.$('[data-role="import-existing"]');
    const start = v.$('[data-role="new-startup-document"]');
    assert.ok((says.compareDocumentPosition(imp) & 4) !== 0, 'the import button comes after the says line');
    assert.ok((imp.compareDocumentPosition(start) & 4) !== 0, 'the start-up button comes after the import button');
  } finally { v.unmount(); }
});

test('choosing Set up this project asks Set up this project?, Cancel sends nothing, and Confirm sends give_order SETUP with an empty subject, once', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="set-up-project"]'));
    assert.deepEqual(state.commands, [], 'one click sends nothing');
    assert.equal(v.$('[data-role="question-text"]')?.textContent, 'Set up this project?', 'the question reads Set up this project?');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    await v.click(v.$('[data-role="set-up-project"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'SETUP', subject: '' } }], 'Confirm sends give_order SETUP once');
    assert.equal(v.$('[data-role="question-text"]'), null, 'Confirm ends the question');
  } finally { v.unmount(); }
});
