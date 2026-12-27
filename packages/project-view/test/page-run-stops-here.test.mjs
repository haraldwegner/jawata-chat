// T6d (28i R1.2-7, audit F4, ruling 41): only the release row whose stages hold the last marked stage of the sprint draws
// "run stops here"; every other release row draws only its own engine word, and a deliverable row never draws it.
// The engine says which stage that is in the snapshot's top-level releases list: each entry carries runStopsHere, and the
// page draws the element on the sprint's progress release row that lists the flagged entry's stage.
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
/** Reads a recorded page state from the fixtures folder, as the engine recorded it. */
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

/**
 * One open sprint 28i with stages 1, 2 and 3 (each marked as the argument says), three release progress rows, one per
 * stage, and the snapshot's releases list with one entry per stage. extraRows are added after the release rows.
 * The entry of the last marked stage by order carries runStopsHere true; every other entry carries false, and all do
 * when no stage is marked.
 */
function threeStages(marks, extraRows = []) {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0];
  const stages = ['1', '2', '3'].map((id, i) => ({ ...sprint.stages[0], id, order: i + 1, mark: marks[i] }));
  const lastMarked = marks.reduce((last, mark, i) => (mark ? i : last), -1);
  const release = (name, stageId, releaseState) => ({
    row: 'release', name, passed: 0, total: 1, percent: 0, stages: [stageId], releaseState,
  });
  const progress = [
    release('Release A', '1', 'after 1'),
    release('Release B', '2', 'after 2'),
    release('Release C', '3', 'after 3'),
    ...extraRows,
  ];
  const releases = ['1', '2', '3'].map((stageId, i) => ({
    kind: 'release', sprint: '28i', stage: stageId, state: 'waiting', runStopsHere: lastMarked === i,
  }));
  return { ...snapshot, closed: [], releases, sprints: [{ ...sprint, name: '28i', standing: 'open', stages, progress }] };
}

/** Mounts the project view on a snapshot and returns the query helpers and a dispose. */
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

/** The names of the rows (by data-name) that hold a run-stops-here element. */
function rowsHoldingRunStop(v) {
  return v.$$('[data-role="progress-row"]').filter(r => r.querySelector('[data-role="run-stops-here"]')).map(r => r.getAttribute('data-name'));
}

/** The id of the last marked stage of a sprint by order, or null when no stage is marked. */
function lastMarkedId(sprint) {
  const marked = sprint.stages.filter(t => t.mark);
  if (marked.length === 0) return null;
  return marked.reduce((a, b) => (b.order > a.order ? b : a)).id;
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

test('(7) in the recorded state stages-28h-bugfixes, the rows holding run stops here are exactly the sprint release rows that list a stage of a flagged releases entry, at least one', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const flagged = snapshot.releases.filter(r => r.runStopsHere === true);
  assert.ok(flagged.length >= 1, 'the recorded state flags no entry of releases with runStopsHere true');
  const expected = snapshot.sprints.flatMap(s => (s.progress || [])
    .filter(r => r.row === 'release' && flagged.some(f => f.sprint === s.name && r.stages.includes(f.stage)))
    .map(r => r.name));
  assert.ok(expected.length >= 1, 'no sprint release row lists a flagged stage, so the test reads no row');
  const v = await drawWith(snapshot);
  try {
    assert.deepEqual([...rowsHoldingRunStop(v)].sort(), [...expected].sort(), 'the drawn run-stops-here rows differ from the flagged release rows');
  } finally { v.dispose(); }
});

test('(8) with every entry of releases set to runStopsHere false no row draws run stops here; an entry of an unlisted stage set true draws none; an entry of a listed stage set true draws exactly its row', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  for (const r of snapshot.releases) r.runStopsHere = false;
  const marked = snapshot.sprints.find(s => s.stages.some(t => t.mark));
  assert.ok(marked, 'the recorded state holds no sprint with a marked stage');
  const listed = (marked.progress || []).find(r => r.row === 'release');
  assert.ok(listed, 'the marked sprint holds no progress release row');

  const off = await drawWith(snapshot);
  try {
    assert.deepEqual(rowsHoldingRunStop(off), [], 'a row draws run stops here although no entry is flagged');
  } finally { off.dispose(); }

  snapshot.releases.push({ kind: 'release', sprint: marked.name, stage: 'none', state: 'waiting', runStopsHere: true });
  const unlisted = await drawWith(snapshot);
  try {
    assert.deepEqual(rowsHoldingRunStop(unlisted), [], 'a row draws run stops here for a stage no progress release row lists');
  } finally { unlisted.dispose(); }

  snapshot.releases.pop();
  snapshot.releases.push({ kind: 'release', sprint: marked.name, stage: listed.stages[0], state: 'waiting', runStopsHere: true });
  const on = await drawWith(snapshot);
  try {
    assert.deepEqual(rowsHoldingRunStop(on), [listed.name], 'the flagged entry does not draw run stops here on its row');
  } finally { on.dispose(); }
});
