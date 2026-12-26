// The sprint head draws the engine's state phrase (statePhrase) before its state words: `back at its brainstorm` and
// `spec not signed off` with their tone, a folded sprint still shows its phrase, a started sprint draws none, an empty or absent phrase draws nothing.
// The recorded states are the engine's own: fixtures/waiting-sign-off.json (28i `back at its brainstorm` with a stage built in the test, 28j `spec not signed off`),
// fixtures/stages-28h-bugfixes.json (sprint 28h-bugfixes: a started stage, so its phrase is empty) and fixtures/closed-startup-missing.json (a sprint whose phrase is empty).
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

const { ProjectPage, isProjectSnapshot } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const signOff = () => fixture('waiting-sign-off.json');
const bugfixes = () => fixture('stages-28h-bugfixes.json');
const closed = () => fixture('closed-startup-missing.json');
// The recorded waiting state, with sprint 28i given one stage copied from sprint 28h-bugfixes: marked and not running, so its head has a fold button and state words.
const signOffWithStage = () => {
  const state = signOff();
  state.sprints.find(s => s.name === '28i').stages = [{ ...bugfixes().sprints[0].stages[0], mark: true, running: false }];
  return state;
};
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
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

// The sprint head that names the sprint.
const headOf = (v, name) => v.$$('[data-role="sprint-head"]').find(h => h.textContent.includes(name));

test('the head of sprint 28i draws `back at its brainstorm` with data-tone you', async () => {
  const { source } = stubSource(signOff());
  const v = await mount(source);
  try {
    const phrase = headOf(v, '28i')?.querySelector('[data-role="sprint-phrase"]');
    assert.ok(phrase, 'the head of 28i draws no sprint-phrase element');
    assert.equal(phrase.textContent, 'back at its brainstorm');
    assert.equal(phrase.getAttribute('data-tone'), 'you');
  } finally { v.unmount(); }
});

test('the head of sprint 28j draws `spec not signed off` with data-tone quiet', async () => {
  const { source } = stubSource(signOff());
  const v = await mount(source);
  try {
    const phrase = headOf(v, '28j')?.querySelector('[data-role="sprint-phrase"]');
    assert.ok(phrase, 'the head of 28j draws no sprint-phrase element');
    assert.equal(phrase.textContent, 'spec not signed off');
    assert.equal(phrase.getAttribute('data-tone'), 'quiet');
  } finally { v.unmount(); }
});

test('a folded sprint still shows its phrase in its head', async () => {
  const { source } = stubSource(signOffWithStage());
  const v = await mount(source);
  try {
    const head = headOf(v, '28i');
    const fold = head.querySelector('[data-role="fold-sprint"]');
    assert.ok(fold, 'the head of 28i has no fold-sprint button');
    await v.click(fold);
    assert.equal(headOf(v, '28i').querySelector('[data-role="fold-sprint"]').getAttribute('aria-expanded'), 'false', 'sprint 28i did not fold');
    const phrase = headOf(v, '28i').querySelector('[data-role="sprint-phrase"]');
    assert.ok(phrase, 'the folded head of 28i draws no sprint-phrase element');
    assert.equal(phrase.textContent, 'back at its brainstorm');
  } finally { v.unmount(); }
});

test('a sprint whose phrase is empty draws no sprint-phrase element, and the page draws one per sprint with a non-empty phrase', async () => {
  const state = closed();
  const empty = state.sprints.find(s => s.statePhrase === '');
  assert.ok(empty, 'the fixture holds no sprint with an empty phrase');
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    const withPhrase = state.sprints.filter(s => typeof s.statePhrase === 'string' && s.statePhrase !== '').length;
    assert.equal(v.$$('[data-role="sprint-phrase"]').length, withPhrase, 'the page drew a different number of phrases than the sprints with a non-empty phrase');
  } finally { v.unmount(); }
});

test('a sprint row without statePhrase draws no phrase and the page does not throw', async () => {
  const state = signOff();
  delete state.sprints.find(s => s.name === '28i').statePhrase;
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    assert.ok(headOf(v, '28i'), 'the head of 28i is not drawn');
    assert.equal(headOf(v, '28i').querySelector('[data-role="sprint-phrase"]'), null, 'an absent phrase was drawn');
  } finally { v.unmount(); }
});

test('the head draws the phrase, then ` · `, then the state words when the sprint also has them', async () => {
  const { source } = stubSource(signOffWithStage());
  const v = await mount(source);
  try {
    const head = headOf(v, '28i');
    const phrase = head.querySelector('[data-role="sprint-phrase"]');
    const state = head.querySelector('[data-role="sprint-state"]');
    assert.ok(phrase, 'the head of 28i draws no phrase');
    assert.ok(state, 'the head of 28i draws no state words, so the joined text cannot be checked');
    const cell = phrase.parentElement;
    assert.equal(cell.textContent, `back at its brainstorm · ${state.textContent}`);
  } finally { v.unmount(); }
});

test('a started sprint draws no phrase: the head of 28h-bugfixes draws no sprint-phrase element', async () => {
  const { source } = stubSource(bugfixes());
  const v = await mount(source);
  try {
    assert.ok(headOf(v, '28h-bugfixes'), 'the head of 28h-bugfixes is not drawn');
    assert.equal(headOf(v, '28h-bugfixes').querySelector('[data-role="sprint-phrase"]'), null, 'the started sprint 28h-bugfixes drew a phrase');
  } finally { v.unmount(); }
});

test('the guard accepts the recorded state and refuses a sprint whose statePhrase is a number', () => {
  assert.equal(isProjectSnapshot(signOff()), true, 'the recorded state is refused by the guard');
  const broken = signOff();
  broken.sprints[0].statePhrase = 7;
  assert.equal(isProjectSnapshot(broken), false, 'a sprint with a numeric statePhrase is accepted by the guard');
});
