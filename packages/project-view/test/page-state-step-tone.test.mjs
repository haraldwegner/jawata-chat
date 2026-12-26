// The sprint phrase's tone follows the engine's stateStep: `you` when the sprint is at BRAINSTORM, `quiet` otherwise,
// and never the words of the phrase. The recorded states are the engine's own: fixtures/waiting-sign-off.json
// (28i at BRAINSTORM with `back at its brainstorm`, 28j at SPEC with `spec not signed off`).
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

/** Reads a recorded page state from the fixtures folder, as the engine recorded it. */
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
/** The recorded state with 28i at BRAINSTORM and 28j at SPEC, a fresh copy for each test. */
const signOff = () => fixture('waiting-sign-off.json');
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

/** A stub source: it answers snapshot() with the snapshot it holds and records every command. */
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

/** Mounts the page on a stub source and returns the query helpers and an unmount. */
async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    $$: (selector) => [...container.querySelectorAll(selector)],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** The sprint head that names the sprint, or undefined. */
const headOf = (v, name) => v.$$('[data-role="sprint-head"]').find(h => h.textContent.includes(name));

test('the phrase of 28i at BRAINSTORM is toned you whatever its words, when the words are changed in memory', async () => {
  const state = signOff();
  state.sprints.find(s => s.name === '28i').statePhrase = 'some other words entirely';
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    const phrase = headOf(v, '28i')?.querySelector('[data-role="sprint-phrase"]');
    assert.ok(phrase, 'the head of 28i draws no sprint-phrase element');
    assert.equal(phrase.getAttribute('data-tone'), 'you', 'the tone of 28i at BRAINSTORM is not you');
  } finally { v.unmount(); }
});

test('the phrase of 28j at SPEC is toned quiet, even when its words are those of a brainstorm in memory', async () => {
  const state = signOff();
  const sprint = state.sprints.find(s => s.name === '28j');
  sprint.stateStep = 'SPEC';
  sprint.statePhrase = 'back at its brainstorm';
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    const phrase = headOf(v, '28j')?.querySelector('[data-role="sprint-phrase"]');
    assert.ok(phrase, 'the head of 28j draws no sprint-phrase element');
    assert.equal(phrase.getAttribute('data-tone'), 'quiet', 'the tone of 28j at SPEC is not quiet');
  } finally { v.unmount(); }
});

test('the phrase of 28i with stateStep null in memory is toned quiet, its phrase left as the fixture has it', async () => {
  const state = signOff();
  state.sprints.find(s => s.name === '28i').stateStep = null;
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    const phrase = headOf(v, '28i')?.querySelector('[data-role="sprint-phrase"]');
    assert.ok(phrase, 'the head of 28i draws no sprint-phrase element');
    assert.equal(phrase.getAttribute('data-tone'), 'quiet', 'the tone of 28i with a null stateStep is not quiet');
  } finally { v.unmount(); }
});
