// T4b (28i R1.2-3, census C30): every stage row of a sprint is drawn once, under the progress row whose `stages` names it.
// A stage no row names is drawn in the loose-stages list, never hidden; a sprint with no progress draws every stage there.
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

const row = (fields) => ({ changedAt: null, changedBy: null, stages: [], ...fields });

/** stages-28h-bugfixes.json whose first sprint holds four progress rows; the stages 2c to 4 are named by no row. */
const withRows = () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = [
    row({ row: 'deliverable', name: 'The page', passed: 6, total: 10, percent: 60, said: '6 of 10 steps', stages: ['1', '1a'] }),
    row({ row: 'deliverable', name: 'The engine', passed: 2, total: 8, percent: 25, said: '2 of 8 steps', stages: ['1b'] }),
    row({ row: 'fixes', name: 'Fixes', passed: 1, total: 2, percent: 50, said: '1 of 2 steps', stages: ['2a'] }),
    row({ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, said: '0 of 1 steps', stages: ['2b'] }),
  ];
  snapshot.sprints[0].whole = { passed: 9, total: 21, percent: 42, said: '9 of 21 steps' };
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
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const STAGE = '[data-role="stage-row"]';
const LOOSE = '[data-role="loose-stages"]';
const ROW_OF = { '1': 'The page', '1a': 'The page', '1b': 'The engine', '2a': 'Fixes', '2b': 'Release' };

test('every stage row of the sprint is drawn exactly once, and a stage a row names sits under that row\'s progress row', async () => {
  const snapshot = withRows();
  const v = await drawWith(snapshot);
  try {
    const sprint = v.$$('[data-role="sprint"]')[0];
    const drawn = [...sprint.querySelectorAll(STAGE)];
    assert.equal(drawn.length, snapshot.sprints[0].stages.length);
    for (const id of Object.keys(ROW_OF)) {
      const hits = [...sprint.querySelectorAll(`${STAGE}[data-stage-id="${id}"]`)];
      assert.equal(hits.length, 1, `stage ${id} is drawn once`);
      const owner = hits[0].closest('[data-role="progress-row"]');
      assert.ok(owner !== null, `stage ${id} sits under a progress row`);
      assert.equal(owner.getAttribute('data-name'), ROW_OF[id], `stage ${id} sits under the row that names it`);
    }
  } finally { v.dispose(); }
});

test('a stage that no row names is drawn in the loose-stages list, and that list is not hidden', async () => {
  const v = await drawWith(withRows());
  try {
    const sprint = v.$$('[data-role="sprint"]')[0];
    const hits = [...sprint.querySelectorAll(`${STAGE}[data-stage-id="2c"]`)];
    assert.equal(hits.length, 1, 'stage 2c is drawn once');
    const loose = hits[0].closest(LOOSE);
    assert.ok(loose !== null, 'stage 2c sits in the loose-stages list');
    assert.ok(!loose.hasAttribute('hidden'), 'the loose-stages list is not hidden');
    assert.ok(hits[0].closest('[data-role="progress-row"]') === null, 'stage 2c sits under no progress row');
  } finally { v.dispose(); }
});

test('a stage named by two rows is drawn once, inside the first row\'s row-stages, and a right click on it opens exactly one pop-up menu in the page', async () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = [
    row({ row: 'deliverable', name: 'The page', passed: 6, total: 10, percent: 60, said: '6 of 10 steps', stages: ['1', '1a'] }),
    row({ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, said: '0 of 1 steps', stages: ['1a', '2b'] }),
  ];
  const v = await drawWith(snapshot);
  try {
    const sprint = v.$$('[data-role="sprint"]')[0];
    const hits = [...sprint.querySelectorAll(`${STAGE}[data-stage-id="1a"]`)];
    assert.ok(hits.length === 1, `stage 1a is drawn once, not ${hits.length} times`);
    const owner = hits[0].closest('[data-role="progress-row"]');
    assert.ok(owner !== null && owner.getAttribute('data-name') === 'The page', 'stage 1a sits inside the first row');
    assert.ok(owner.querySelector('[data-role="row-stages"]').contains(hits[0]), 'stage 1a sits in that row\'s row-stages');
    await act(async () => { hits[0].dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    assert.ok(v.$$('[data-role="stage-menu"]').length === 1, 'exactly one pop-up menu is open after the right click');
  } finally { v.dispose(); }
});

test('a sprint with no progress draws every one of its stages in the loose-stages list', async () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  delete snapshot.sprints[0].progress;
  const v = await drawWith(snapshot);
  try {
    const sprint = v.$$('[data-role="sprint"]')[0];
    const drawn = [...sprint.querySelectorAll(STAGE)];
    assert.equal(drawn.length, snapshot.sprints[0].stages.length);
    assert.ok(drawn.length > 0, 'the sprint has stages to draw');
    for (const s of drawn) {
      const loose = s.closest(LOOSE);
      assert.ok(loose !== null, `stage ${s.getAttribute('data-stage-id')} sits in loose-stages`);
      assert.ok(!loose.hasAttribute('hidden'), 'loose-stages is not hidden');
    }
  } finally { v.dispose(); }
});
