// PM12: the progress rows of a sprint (28i R1.1, C2c page half, T4).
// Each sprint draws one row per deliverable, the fixes row, the not-placed row and the release row, each with a bar and the engine's percentage;
// the sprint's head carries the whole. The page counts nothing: the width of a bar is the engine's `percent`, its title "<passed> of <total> steps passed".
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

const row = (fields) => ({ changedAt: null, changedBy: null, stages: [], ...fields });

/** stages-28h-bugfixes.json whose first sprint holds the four progress rows and the whole of the measure. */
const withRows = () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = [
    row({ row: 'deliverable', name: 'The page', passed: 6, total: 10, percent: 60, changedAt: '2026-12-20T10:00:00Z', changedBy: 3, said: '6 of 10 steps; 3 added on 2026-12-20', stages: ['1', '1a'] }),
    row({ row: 'deliverable', name: 'The engine', passed: 2, total: 8, percent: 25, said: '2 of 8 steps', stages: ['1b'] }),
    row({ row: 'fixes', name: 'Fixes', passed: 1, total: 2, percent: 50, said: '1 of 2 steps', stages: ['2a'] }),
    row({ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, said: '0 of 1 steps', stages: ['2b'] }),
  ];
  snapshot.sprints[0].whole = { passed: 9, total: 21, percent: 42, changedAt: '2026-12-20T10:00:00Z', changedBy: 3, said: '9 of 21 steps; 3 added on 2026-12-20' };
  return snapshot;
};

/** Draws the page. The caller disposes it. */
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
    click: async (target) => { await act(async () => { target.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const sprintOf = (v, index = 0) => v.$$('[data-role="sprint"]')[index];
const ROWS = '[data-role="stages-list"] [data-role="progress-row"], [data-role="progress"] [data-role="progress-row"]';

test('the sprint draws one progress row per row in the engine\'s order, the release first in the stage list and the fixes row below both deliverables, each with its name', async () => {
  const v = await drawWith(withRows());
  try {
    const rows = [...sprintOf(v).querySelectorAll(ROWS)];
    assert.deepEqual(rows.map(r => r.getAttribute('data-row')), ['release', 'deliverable', 'deliverable', 'fixes']);
    assert.deepEqual(rows.map(r => r.querySelector('[data-role="progress-name"]').textContent), ['Release', 'The page', 'The engine', 'Fixes']);
  } finally { v.dispose(); }
});

test('each row holds one progress bar with the passed and total steps, the counts as its title, and a fill whose width is exactly the engine\'s percent', async () => {
  const v = await drawWith(withRows());
  try {
    const rows = [...sprintOf(v).querySelectorAll(ROWS)];
    const expected = [
      { now: '0', max: '1', title: '0 of 1 steps passed', width: '0%' },
      { now: '6', max: '10', title: '6 of 10 steps passed; 3 added on 2026-12-20', width: '60%' },
      { now: '2', max: '8', title: '2 of 8 steps passed', width: '25%' },
      { now: '1', max: '2', title: '1 of 2 steps passed', width: '50%' },
    ];
    assert.equal(rows.length, 4);
    rows.forEach((r, i) => {
      const bars = r.querySelectorAll('[data-role="progress-bar"]');
      assert.equal(bars.length, 1);
      const bar = bars[0];
      assert.equal(bar.getAttribute('role'), 'progressbar');
      assert.equal(bar.getAttribute('aria-valuemin'), '0');
      assert.equal(bar.getAttribute('aria-valuemax'), expected[i].max);
      assert.equal(bar.getAttribute('aria-valuenow'), expected[i].now);
      assert.equal(bar.getAttribute('title'), expected[i].title);
      const fill = bar.querySelector('[data-role="progress-track"] [data-role="progress-fill"]');
      assert.ok(fill, 'a fill inside a track');
      assert.equal(fill.style.width, expected[i].width);
    });
  } finally { v.dispose(); }
});

test('the percentage text of each row is the engine\'s percent with a percent sign', async () => {
  const v = await drawWith(withRows());
  try {
    const rows = [...sprintOf(v).querySelectorAll(ROWS)];
    assert.deepEqual(rows.map(r => r.querySelector('[data-role="progress-percent"]')?.textContent), ['0%', '60%', '25%', '50%']);
  } finally { v.dispose(); }
});

test('the page counts nothing: percent 33 over 6 of 10 draws 33%, and total 0 with percent null draws a fill of 0%, no percent text and still the counts as its title', async () => {
  const snapshot = withRows();
  snapshot.sprints[0].progress = [
    row({ row: 'deliverable', name: 'Counted', passed: 6, total: 10, percent: 33, said: '6 of 10 steps' }),
    row({ row: 'deliverable', name: 'Empty', passed: 0, total: 0, percent: null, said: 'no steps yet' }),
  ];
  const v = await drawWith(snapshot);
  try {
    const [counted, empty] = [...sprintOf(v).querySelectorAll(ROWS)];
    assert.equal(counted.querySelector('[data-role="progress-fill"]').style.width, '33%');
    assert.equal(counted.querySelector('[data-role="progress-percent"]').textContent, '33%');
    assert.equal(empty.querySelector('[data-role="progress-fill"]').style.width, '0%');
    assert.equal(empty.querySelectorAll('[data-role="progress-percent"]').length, 0);
    assert.equal(empty.querySelector('[data-role="progress-bar"]').getAttribute('title'), '0 of 0 steps passed');
  } finally { v.dispose(); }
});

test('the whole is drawn once in the sprint\'s head, a bar with 9 of 21, a fill of 42%, the text 42% and the counts as its title', async () => {
  const v = await drawWith(withRows());
  try {
    const wholes = sprintOf(v).querySelectorAll('[data-role="sprint-head"] [data-role="sprint-whole"]');
    assert.equal(wholes.length, 1);
    assert.equal(sprintOf(v).querySelectorAll('[data-role="sprint-whole"]').length, 1);
    const bar = wholes[0].querySelector('[data-role="progress-bar"]');
    assert.equal(bar.getAttribute('aria-valuenow'), '9');
    assert.equal(bar.getAttribute('aria-valuemax'), '21');
    assert.equal(bar.getAttribute('title'), '9 of 21 steps passed; 3 added on 2026-12-20');
    assert.equal(wholes[0].querySelector('[data-role="progress-fill"]').style.width, '42%');
    assert.equal(wholes[0].querySelector('[data-role="progress-percent"]').textContent, '42%');
  } finally { v.dispose(); }
});

test('folding the sprint takes the progress rows away and keeps the whole', async () => {
  const v = await drawWith(withRows());
  try {
    assert.equal(sprintOf(v).querySelectorAll(ROWS).length, 4);
    await v.click(sprintOf(v).querySelector('[data-role="fold-sprint"]'));
    assert.equal(sprintOf(v).querySelectorAll('[data-role="progress"]').length, 0);
    assert.equal(sprintOf(v).querySelectorAll('[data-role="progress-row"]').length, 0);
    assert.equal(sprintOf(v).querySelectorAll('[data-role="sprint-head"] [data-role="sprint-whole"]').length, 1);
  } finally { v.dispose(); }
});

test('a sprint with no progress key and no whole key draws no progress list and no sprint whole', async () => {
  const snapshot = withRows();
  delete snapshot.sprints[0].progress;
  delete snapshot.sprints[0].whole;
  const v = await drawWith(snapshot);
  try {
    assert.equal(sprintOf(v).querySelectorAll('[data-role="progress"]').length, 0);
    assert.equal(sprintOf(v).querySelectorAll('[data-role="sprint-whole"]').length, 0);
  } finally { v.dispose(); }
});

test('the stage rows still hold their own bar, one per stage row, and none sits inside a progress row', async () => {
  const snapshot = withRows();
  const v = await drawWith(snapshot);
  try {
    const sprint = sprintOf(v);
    const stageBars = sprint.querySelectorAll('[data-role="bar"]');
    assert.ok(stageBars.length > 0);
    assert.equal(stageBars.length, snapshot.sprints[0].stages.length);
    const barsInRows = [...sprint.querySelectorAll('[data-role="progress-row"] [data-role="bar"]')];
    assert.ok(barsInRows.every(b => b.closest('[data-role="row-stages"]') !== null), 'a stage bar inside a progress row sits in its row-stages list (T4b)');
    assert.equal(sprint.querySelectorAll('[data-role="sprint-whole"] [data-role="bar"]').length, 0);
  } finally { v.dispose(); }
});

for (const name of ['empty.json', 'stages-28h-bugfixes.json', 'marked-two.json', 'marked-three.json', 'release-waiting.json', 'single-paused.json']) {
  test(`over ${name} the page draws as many progress rows as the sprints hold in all, and one sprint whole per sprint that holds one`, async () => {
    const snapshot = fixture(name);
    // the unplaced row is not drawn (ruling 15, T2d): the rows counted are the drawn kinds only
    const rowsIn = snapshot.sprints.reduce((n, s) => n + (s.progress ? s.progress.filter(r => r.row !== 'unplaced').length : 0), 0);
    const wholesIn = snapshot.sprints.filter(s => s.whole).length;
    const v = await drawWith(snapshot);
    try {
      assert.equal(v.$$('[data-role="progress-row"]').length, rowsIn);
      assert.equal(v.$$('[data-role="sprint-whole"]').length, wholesIn);
    } finally { v.dispose(); }
  });
}

test('the guard accepts the snapshot above, a progress row with percent null and a stage serving nothing, and refuses the malformed ones', () => {
  assert.equal(isProjectSnapshot(withRows()), true);

  const nullPercent = withRows();
  nullPercent.sprints[0].progress[1] = row({ row: 'unplaced', name: 'Nobody', passed: 0, total: 0, percent: null, said: 'none' });
  assert.equal(isProjectSnapshot(nullPercent), true);

  const serves = withRows();
  serves.sprints[0].stages[0].serves = { deliverable: null, fix: false };
  assert.equal(isProjectSnapshot(serves), true);
  serves.sprints[0].stages[0].serves = { deliverable: 'The page', fix: true };
  assert.equal(isProjectSnapshot(serves), true);

  const otherRow = withRows();
  otherRow.sprints[0].progress[0].row = 'other';
  assert.equal(isProjectSnapshot(otherRow), false);

  const textPassed = withRows();
  textPassed.sprints[0].progress[0].passed = '6';
  assert.equal(isProjectSnapshot(textPassed), false);

  const textPercent = withRows();
  textPercent.sprints[0].progress[0].percent = '60';
  assert.equal(isProjectSnapshot(textPercent), false);

  const noTotal = withRows();
  delete noTotal.sprints[0].whole.total;
  assert.equal(isProjectSnapshot(noTotal), false);

  const textFix = withRows();
  textFix.sprints[0].stages[0].serves = { deliverable: null, fix: 'no' };
  assert.equal(isProjectSnapshot(textFix), false);
});
