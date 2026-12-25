// R1.2-3 round 3, B2 (ruling 22): the release progress row draws the state word the engine sends in releaseState, never a word
// derived from the percentage; a row without the key draws no state word; the guard accepts the three forms and refuses the rest.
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

const { ProjectView, isProjectSnapshot } = await import('../dist/index.js');
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

// The recorded release-waiting fixture, parsed afresh, with the fields of its release progress row set in memory; undefined removes a key.
function withRelease(fields) {
  const snap = fixture('release-waiting.json');
  const sprint = snap.sprints.find(s => s.progress.some(r => r.row === 'release'));
  const row = sprint.progress.find(r => r.row === 'release');
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) { delete row[key]; } else { row[key] = value; }
  }
  return snap;
}

test('release state: the release row draws released when the engine says released, even at 50 percent', async () => {
  const v = await drawWith(withRelease({ releaseState: 'released', percent: 50 }));
  try {
    const state = v.$('[data-role="progress-row"][data-row="release"] [data-role="release-state"]');
    assert.ok(state, 'the release row draws its state word');
    assert.equal(state.textContent, 'released', 'the word is the engine word, not one derived from the percentage');
  } finally { v.dispose(); }
});

test('release state: a release row at 100 percent that the engine says waits for you draws waits for you, not released', async () => {
  const v = await drawWith(withRelease({ releaseState: 'waits for you', percent: 100 }));
  try {
    const state = v.$('[data-role="progress-row"][data-row="release"] [data-role="release-state"]');
    assert.ok(state, 'the release row draws its state word');
    assert.equal(state.textContent, 'waits for you', 'an unpublished row is not released');
  } finally { v.dispose(); }
});

test('release state: a release row at 100 percent that the engine says after 2c draws after 2c', async () => {
  const v = await drawWith(withRelease({ releaseState: 'after 2c', percent: 100 }));
  try {
    const state = v.$('[data-role="progress-row"][data-row="release"] [data-role="release-state"]');
    assert.ok(state, 'the release row draws its state word');
    assert.equal(state.textContent, 'after 2c', 'the word names the stage the record ships after');
  } finally { v.dispose(); }
});

test('release state: a release row with no releaseState key draws no state word, even at 100 percent with a waiting release', async () => {
  const v = await drawWith(withRelease({ releaseState: undefined, percent: 100 }));
  try {
    const row = v.$('[data-role="progress-row"][data-row="release"]');
    assert.ok(row, 'the release row is drawn');
    assert.equal(row.querySelectorAll('[data-role="release-state"]').length, 0, 'no state word without the key');
  } finally { v.dispose(); }
});

test('release state guard: accepts the three forms of releaseState and a release row with none', () => {
  assert.equal(isProjectSnapshot(withRelease({ releaseState: 'released' })), true, 'released is accepted');
  assert.equal(isProjectSnapshot(withRelease({ releaseState: 'after 2c' })), true, 'after 2c is accepted');
  assert.equal(isProjectSnapshot(withRelease({ releaseState: 'waits for you' })), true, 'waits for you is accepted');
  assert.equal(isProjectSnapshot(withRelease({ releaseState: undefined })), true, 'an absent key is accepted');
});

test('release state guard: refuses a number, the word soon, and after with no stage', () => {
  assert.equal(isProjectSnapshot(withRelease({ releaseState: 3 })), false, 'a number is refused');
  assert.equal(isProjectSnapshot(withRelease({ releaseState: 'soon' })), false, 'soon is refused');
  assert.equal(isProjectSnapshot(withRelease({ releaseState: 'after ' })), false, 'after with no stage is refused');
});
