// T6e (R1.2-3): the sprints heading above the drawn sprints, and the state words of each sprint head.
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

const TITLE = 'What the sprint is doing now: its marked stages, the stage that runs, a release that waits for you.';

// A sprint built from the base fixture's sprint, with the given name, standing, and stages.
function sprintOf(name, stages, standing = 'open') {
  const base = fixture('stages-28h-bugfixes.json').sprints[0];
  return { ...base, name, standing, stages, phases: [], deliverables: [], progress: [], unread: [] };
}

// A stage built from the base fixture's first stage, with the given id, order and patch.
function stageOf(id, order, patch = {}) {
  const base = fixture('stages-28h-bugfixes.json').sprints[0].stages[0];
  return { ...base, id, order, mark: false, running: false, ...patch };
}

// A snapshot of the given sprints and waiting rows; the rest is the base fixture, with no closed sprints.
function snapshotWith(sprints, waitingForYou = []) {
  const snapshot = fixture('stages-28h-bugfixes.json');
  return { ...snapshot, closed: [], sprints, waitingForYou };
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

test('(1) two open sprints draw one sprints-heading reading "Sprints" before the first sprint section', async () => {
  const v = await drawWith(snapshotWith([
    sprintOf('28a', [stageOf('1', 1)]),
    sprintOf('28b', [stageOf('1', 1)]),
  ]));
  try {
    const headings = v.$$('[data-role="sprints-heading"]');
    assert.equal(headings.length, 1, 'the snapshot draws exactly one sprints-heading');
    assert.equal(headings[0].tagName, 'H3', 'the sprints-heading is an h3');
    assert.equal(headings[0].textContent, 'Sprints', 'the sprints-heading reads "Sprints"');
    const first = v.$('[data-role="sprint"]');
    assert.ok(first, 'the snapshot draws a sprint section');
    assert.ok((headings[0].compareDocumentPosition(first) & 4) !== 0, 'the sprints-heading comes before the first sprint section');
  } finally { v.dispose(); }
});

test('(1b) a snapshot with no sprints draws no sprints-heading', async () => {
  const v = await drawWith(snapshotWith([]));
  try {
    assert.equal(v.$$('[data-role="sprints-heading"]').length, 0, 'no sprints-heading is drawn');
  } finally { v.dispose(); }
});

test('(1c) a snapshot whose only sprint is closed draws no sprints-heading', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1)], 'closed')]));
  try {
    assert.equal(v.$$('[data-role="sprints-heading"]').length, 0, 'no sprints-heading is drawn when no sprint is drawn');
  } finally { v.dispose(); }
});

test('(2) one marked stage reads "1 marked" in the sprint-state', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1, { mark: true })])]));
  try {
    const state = v.$('[data-role="sprint-state"]');
    assert.ok(state, 'the sprint head draws one sprint-state');
    assert.equal(state.textContent, '1 marked', 'the sprint-state reads "1 marked"');
  } finally { v.dispose(); }
});

test('(2b) two marked stages read "2 marked" in the sprint-state', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1, { mark: true }), stageOf('2', 2, { mark: true })])]));
  try {
    const state = v.$('[data-role="sprint-state"]');
    assert.ok(state, 'the sprint head draws one sprint-state');
    assert.equal(state.textContent, '2 marked', 'the sprint-state reads "2 marked"');
  } finally { v.dispose(); }
});

test('(2c) no marked stage and nothing running draws no sprint-state', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1)])]));
  try {
    assert.ok(v.$('[data-role="sprint-state"]') === null, 'the sprint head draws no sprint-state');
  } finally { v.dispose(); }
});

test('(3) a running stage 2b_1 and two marked stages read "2b_1 running · 2 marked"', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [
    stageOf('2b_1', 1, { running: true }),
    stageOf('2b_2', 2, { mark: true }),
    stageOf('3', 3, { mark: true }),
  ])]));
  try {
    const state = v.$('[data-role="sprint-state"]');
    assert.ok(state, 'the sprint head draws one sprint-state');
    assert.equal(state.textContent, '2b_1 running · 2 marked', 'the sprint-state reads "2b_1 running · 2 marked"');
  } finally { v.dispose(); }
});

test('(4) a waiting release row for stage 2b_2 and one marked stage read "1 marked · release R2b_2 waits" with the title', async () => {
  const release = { kind: 'release', sprint: '28a', stage: '2b_2' };
  const v = await drawWith(snapshotWith([
    sprintOf('28a', [stageOf('2b_2', 1, { mark: true }), stageOf('3', 2)]),
    sprintOf('28b', [stageOf('1', 1)]),
  ], [release]));
  try {
    const states = v.$$('[data-role="sprint-state"]');
    assert.equal(states.length, 1, 'only the sprint with words draws a sprint-state');
    const state = states[0];
    assert.equal(state.textContent, '1 marked · release R2b_2 waits', 'the sprint-state reads "1 marked · release R2b_2 waits"');
    assert.equal(state.getAttribute('title'), TITLE, 'the sprint-state carries the sprint title');
    const head = state.closest('[data-role="sprint-head"]');
    assert.equal(head.querySelector('h2').textContent, '28a', 'the state words sit in the head of sprint 28a');
  } finally { v.dispose(); }
});

test('(4b) the state words of one sprint are not drawn in another sprint head', async () => {
  const v = await drawWith(snapshotWith([
    sprintOf('28a', [stageOf('2b_1', 1, { running: true })]),
    sprintOf('28b', [stageOf('1', 1, { mark: true })]),
  ]));
  try {
    const states = v.$$('[data-role="sprint-state"]');
    assert.equal(states.length, 2, 'each sprint with words draws its own sprint-state');
    assert.equal(states[0].textContent, '2b_1 running', 'sprint 28a reads only its own running stage');
    assert.equal(states[1].textContent, '1 marked', 'sprint 28b reads only its own marked stage');
  } finally { v.dispose(); }
});
