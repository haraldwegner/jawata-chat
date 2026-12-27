// R1.2-3 Task A: the row "Stages N of M" under a sprint, drawn from the engine's stagesDone and stagesTotal as they are sent.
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

const FIGURE_TITLE = 'Stages closed or released, of the stages the plan names. Release rows are not counted.';

// A sprint built from the base fixture's sprint, with the given name, standing, stages and extra keys.
function sprintOf(name, stages, extra = {}, standing = 'open') {
  const base = fixture('stages-28h-bugfixes.json').sprints[0];
  return { ...base, name, standing, stages, phases: [], deliverables: [], progress: [], unread: [], ...extra };
}

// A stage built from the base fixture's first stage, with the given id, order and patch.
function stageOf(id, order, patch = {}) {
  const base = fixture('stages-28h-bugfixes.json').sprints[0].stages[0];
  return { ...base, id, order, mark: false, running: false, ...patch };
}

// A snapshot of the given sprints; the rest is the base fixture, with no closed sprints.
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
    click: async (selector) => {
      const el = container.querySelector(selector);
      await act(async () => { el.click(); });
    },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('(1) a sprint with stagesDone 3 and stagesTotal 8 draws one stages-count "Stages 3 of 8" with the figure and its title', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesDone: 3, stagesTotal: 8 })]));
  try {
    const counts = v.$$('[data-role="stages-count"]');
    assert.equal(counts.length, 1, 'the sprint draws exactly one stages-count');
    assert.equal(counts[0].textContent, '▾ Stages 3 of 8', 'the stages-count row reads its fold glyph, then "Stages 3 of 8" (T2b: the row has a fold button)');
    const figure = v.$('[data-role="stages-count-figure"]');
    assert.ok(figure, 'the stages-count holds a stages-count-figure');
    assert.equal(figure.textContent, '3 of 8', 'the figure reads "3 of 8"');
    assert.equal(figure.getAttribute('title'), FIGURE_TITLE, 'the figure carries the sentence of the mouseover');
    assert.equal(v.$('[data-role="stages-count-name"]').textContent, 'Stages', 'the name reads "Stages"');
  } finally { v.dispose(); }
});

test('(2) a sprint with neither field draws no stages-count', async () => {
  const sprint = sprintOf('28a', [stageOf('1', 1)]);
  delete sprint.stagesDone;
  delete sprint.stagesTotal;
  const v = await drawWith(snapshotWith([sprint]));
  try {
    assert.equal(v.$$('[data-role="stages-count"]').length, 0, 'no stages-count is drawn');
  } finally { v.dispose(); }
});

test('(3) a sprint with stagesTotal 0 and stagesDone 0 draws no stages-count', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesDone: 0, stagesTotal: 0 })]));
  try {
    assert.equal(v.$$('[data-role="stages-count"]').length, 0, 'no stages-count is drawn when the total is 0');
  } finally { v.dispose(); }
});

test('(4) a sprint with only stagesDone, or only stagesTotal, draws no stages-count', async () => {
  const sprintOnlyDone = sprintOf('28a', [stageOf('1', 1)], { stagesDone: 3 });
  delete sprintOnlyDone.stagesTotal;
  const onlyDone = await drawWith(snapshotWith([sprintOnlyDone]));
  try {
    assert.equal(onlyDone.$$('[data-role="stages-count"]').length, 0, 'no stages-count is drawn with only stagesDone');
  } finally { onlyDone.dispose(); }
  const sprintOnlyTotal = sprintOf('28a', [stageOf('1', 1)], { stagesTotal: 8 });
  delete sprintOnlyTotal.stagesDone;
  const onlyTotal = await drawWith(snapshotWith([sprintOnlyTotal]));
  try {
    assert.equal(onlyTotal.$$('[data-role="stages-count"]').length, 0, 'no stages-count is drawn with only stagesTotal');
  } finally { onlyTotal.dispose(); }
});

test('(5) after the fold-sprint click the stages-count is not in the page', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesDone: 3, stagesTotal: 8 })]));
  try {
    assert.equal(v.$$('[data-role="stages-count"]').length, 1, 'the open sprint draws its stages-count');
    await v.click('[data-role="fold-sprint"]');
    assert.equal(v.$$('[data-role="stages-count"]').length, 0, 'the folded sprint draws no stages-count');
  } finally { v.dispose(); }
});

test('(6) two sprints with different figures draw each its own figure inside its own section', async () => {
  const v = await drawWith(snapshotWith([
    sprintOf('28a', [stageOf('1', 1)], { stagesDone: 3, stagesTotal: 8 }),
    sprintOf('28b', [stageOf('1', 1)], { stagesDone: 0, stagesTotal: 5 }),
  ]));
  try {
    const figures = v.$$('[data-role="stages-count-figure"]');
    assert.equal(figures.length, 2, 'each sprint draws its own figure');
    assert.equal(figures[0].textContent, '3 of 8', 'sprint 28a reads its own figure');
    assert.equal(figures[1].textContent, '0 of 5', 'sprint 28b reads its own figure');
    const sections = v.$$('[data-role="sprint"]');
    assert.equal(sections.length, 2, 'two sprint sections are drawn');
    assert.ok(sections[0].contains(figures[0]), 'the 3 of 8 figure sits in the section of 28a');
    assert.ok(sections[1].contains(figures[1]), 'the 0 of 5 figure sits in the section of 28b');
  } finally { v.dispose(); }
});

test('(7) the guard accepts a sprint with the two numbers, and one with neither; refuses a text, a negative and a fraction', () => {
  const base = fixture('stages-28h-bugfixes.json');
  assert.equal(isProjectSnapshot(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesDone: 3, stagesTotal: 8 })])), true,
    'a sprint carrying stagesDone 3 and stagesTotal 8 passes the guard');
  assert.equal(isProjectSnapshot(snapshotWith([sprintOf('28a', [stageOf('1', 1)])])), true,
    'a sprint with neither number passes the guard');
  assert.equal(isProjectSnapshot(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesDone: '3' })])), false,
    'a stagesDone that is the text "3" is refused');
  assert.equal(isProjectSnapshot(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesTotal: -1 })])), false,
    'a stagesTotal of -1 is refused');
  assert.equal(isProjectSnapshot(snapshotWith([sprintOf('28a', [stageOf('1', 1)], { stagesDone: 2.5 })])), false,
    'a stagesDone of 2.5 is refused');
  assert.ok(base, 'the base fixture is read');
});
