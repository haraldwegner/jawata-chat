// T6d (28i R1.2-7, audit F4, ruling 41): only the release row whose stages hold the last marked stage of the sprint draws
// "run stops here"; every other release row draws only its own engine word, and a deliverable row never draws it.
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

const { ProjectView } = await import('../dist/index.js');
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

// One open sprint 28i with stages 1, 2 and 3 (each marked as the argument says) and three release rows, one per stage;
// extraRows are added after them.
function threeStages(marks, extraRows = []) {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0];
  const stages = ['1', '2', '3'].map((id, i) => ({ ...sprint.stages[0], id, order: i + 1, mark: marks[i] }));
  const releases = [
    { row: 'release', name: 'Release A', passed: 0, total: 1, percent: 0, stages: ['1'], releaseState: 'after 1' },
    { row: 'release', name: 'Release B', passed: 0, total: 1, percent: 0, stages: ['2'], releaseState: 'after 2' },
    { row: 'release', name: 'Release C', passed: 0, total: 1, percent: 0, stages: ['3'], releaseState: 'after 3' },
  ];
  return { ...snapshot, closed: [], sprints: [{ ...sprint, name: '28i', standing: 'open', stages, progress: [...releases, ...extraRows] }] };
}

async function drawWith(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

// The names of the rows (by data-name) that hold a run-stops-here element.
function rowsHoldingRunStop(v) {
  return v.$$('[data-role="progress-row"]').filter(r => r.querySelector('[data-role="run-stops-here"]')).map(r => r.getAttribute('data-name'));
}

test('(1) with stages 1 and 2 marked, only Release B holds run stops here', async () => {
  const v = await drawWith(threeStages([true, true, false]));
  try {
    assert.deepEqual(rowsHoldingRunStop(v), ['Release B']);
  } finally { v.dispose(); }
});

test('(2) with only stage 1 marked, only Release A holds run stops here', async () => {
  const v = await drawWith(threeStages([true, false, false]));
  try {
    assert.deepEqual(rowsHoldingRunStop(v), ['Release A']);
  } finally { v.dispose(); }
});

test('(3) with stages 1 and 3 marked, only Release C holds run stops here (the last marked stage by order)', async () => {
  const v = await drawWith(threeStages([true, false, true]));
  try {
    assert.deepEqual(rowsHoldingRunStop(v), ['Release C']);
  } finally { v.dispose(); }
});

test('(4) with no stage marked no release row holds run stops here', async () => {
  const v = await drawWith(threeStages([false, false, false]));
  try {
    assert.deepEqual(rowsHoldingRunStop(v), []);
  } finally { v.dispose(); }
});

test('(5) with stages 1 and 2 marked every release row still draws its own engine word', async () => {
  const v = await drawWith(threeStages([true, true, false]));
  try {
    const word = (name) => v.$(`[data-role="progress-row"][data-name="${name}"] [data-role="release-state"]`)?.textContent;
    assert.equal(word('Release A'), 'after 1', 'Release A draws its word');
    assert.equal(word('Release B'), 'after 2', 'Release B draws its word');
    assert.equal(word('Release C'), 'after 3', 'Release C draws its word');
  } finally { v.dispose(); }
});

test('(6) a deliverable row never holds run stops here, even when it covers the last marked stage', async () => {
  const deliverable = { row: 'deliverable', name: 'D1', passed: 0, total: 1, percent: 0, stages: ['2'] };
  const v = await drawWith(threeStages([true, true, false], [deliverable]));
  try {
    const d1 = v.$('[data-role="progress-row"][data-name="D1"]');
    assert.ok(d1, 'the deliverable row is drawn');
    assert.equal(d1.querySelector('[data-role="run-stops-here"]'), null, 'the deliverable row draws no run stops here');
  } finally { v.dispose(); }
});
