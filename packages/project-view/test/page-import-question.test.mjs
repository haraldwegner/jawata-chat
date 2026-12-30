// A2 (architect watch): the question the page shows before the Import click is the engine's own words for the IMPORT order
// (snapshot.orderWords.IMPORT); with no IMPORT words, absent or empty, it is the page's present sentence.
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

// A stub source: it answers snapshot() with the snapshot it holds, records every command, and answers each command ok.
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

const questionText = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;
const PRESENT_SENTENCE = 'Import the sprints that are not in the record yet?';

/** The import fixture as the engine writes it; `importWords` replaces orderWords.IMPORT (`undefined` deletes the key). */
function snap({ importWords } = {}) {
  const s = fixture('import-found.json');
  if (importWords === undefined) { delete s.orderWords.IMPORT; } else { s.orderWords.IMPORT = importWords; }
  return s;
}

test('with orderWords.IMPORT as the engine words, the question shows exactly those words, sends nothing before Confirm, and Confirm sends give_order IMPORT with an empty subject', async () => {
  const words = 'Starts the record fresh from the plans folder: nothing else is kept.';
  const { source, state } = stubSource(snap({ importWords: words }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="import-order"]'));
    assert.equal(questionText(v), words, 'the question is the engine words for the IMPORT order');
    assert.deepEqual(state.commands, [], 'nothing is sent before Confirm');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'IMPORT', subject: '' } }]);
  } finally { v.unmount(); }
});

test('with a different engine sentence in orderWords.IMPORT, the question shows that other sentence, so the page holds no sentence of its own', async () => {
  const words = 'Takes every sprint in the plans folder into the record, one call each, and names what it could not read.';
  const { source } = stubSource(snap({ importWords: words }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="import-order"]'));
    assert.equal(questionText(v), words, 'the question is the other engine sentence');
    assert.notEqual(questionText(v), PRESENT_SENTENCE, 'the question is not the present page sentence');
  } finally { v.unmount(); }
});

test('with orderWords.IMPORT absent, the question is the present sentence', async () => {
  const { source } = stubSource(snap({ importWords: undefined }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="import-order"]'));
    assert.equal(questionText(v), PRESENT_SENTENCE, 'the question falls back to the present sentence');
  } finally { v.unmount(); }
});

test('with orderWords.IMPORT an empty string, the question is the present sentence and never an empty question', async () => {
  const { source } = stubSource(snap({ importWords: '' }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="import-order"]'));
    assert.equal(questionText(v), PRESENT_SENTENCE, 'an empty IMPORT words falls back to the present sentence');
  } finally { v.unmount(); }
});
