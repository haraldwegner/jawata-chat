// The page over a recorded record of three sprints (R1.3 S1): given that snapshot the page draws the three sprint names
// and no empty block, so the page does not say "no sprints" for a record that has sprints.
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

const SPRINT_NAMES = ['35a', '28l', '28h-bugfixes'];

/** The recorded record: the 28h fixture's one sprint, cloned as three open sprints with the names of three real sprints. */
function recordedSnapshot() {
  const base = structuredClone(fixture('stages-28h-bugfixes.json'));
  const template = base.sprints[0];
  base.sprints = SPRINT_NAMES.map((name) => ({ ...structuredClone(template), name, standing: 'open' }));
  return base;
}

/** Draws the page with the given props; the caller disposes it. */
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
    text: () => container.textContent,
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the three-sprint recorded snapshot passes the page guard isProjectSnapshot', () => {
  assert.equal(isProjectSnapshot(recordedSnapshot()), true);
});

test('the page draws exactly three sprint sections named 35a, 28l and 28h-bugfixes', async () => {
  const v = await drawWith(recordedSnapshot());
  try {
    const names = v.$$('[data-role="sprint"]').map((s) => s.getAttribute('data-sprint'));
    assert.deepEqual([...names].sort(), [...SPRINT_NAMES].sort());
  } finally { v.dispose(); }
});

test('the page with recorded sprints draws no empty block and holds neither "has no project plan yet" nor "No sprints yet"', async () => {
  const v = await drawWith(recordedSnapshot());
  try {
    assert.ok(v.$('[data-role="empty-start"]') === null, 'no empty-start block is drawn');
    assert.ok(!v.text().includes('has no project plan yet'), 'the empty sentence is not drawn');
    assert.ok(!v.text().includes('No sprints yet'), 'the old sentence is not drawn');
  } finally { v.dispose(); }
});
