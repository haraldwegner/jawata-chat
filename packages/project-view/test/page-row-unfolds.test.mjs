// T4b (28i R1.2-3, ruling 5): a progress row of a sprint unfolds to its stages.
// Each progress row (a deliverable, the fixes group, the release row) carries a fold button and an ordered list of the stage rows its `stages` names;
// the list starts hidden, and a click on the button shows it.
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

/** stages-28h-bugfixes.json whose first sprint holds four progress rows, each naming its stages. */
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
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (target) => { await act(async () => { target.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const ROWS = '[data-role="progress"] [data-role="progress-row"]';
const EXPECTED = [
  { name: 'The page', stages: ['1', '1a'] },
  { name: 'The engine', stages: ['1b'] },
  { name: 'Fixes', stages: ['2a'] },
  { name: 'Release', stages: ['2b'] },
];

test('each progress row draws a fold button, folded at the start, and a row-stages list that holds the stage rows its row names', async () => {
  const v = await drawWith(withRows());
  try {
    const rows = [...v.$$(ROWS)];
    assert.equal(rows.length, 3);
    rows.forEach((r, i) => {
      const fold = r.querySelector('[data-role="fold-row"]');
      assert.ok(fold, `row ${EXPECTED[i].name} draws a fold-row button`);
      assert.equal(fold.getAttribute('aria-expanded'), 'false');
      const list = r.querySelector('[data-role="row-stages"]');
      assert.ok(list, `row ${EXPECTED[i].name} draws a row-stages list`);
      assert.ok(list.hasAttribute('hidden'), `row ${EXPECTED[i].name} starts folded: its stages are hidden`);
      const drawn = [...list.querySelectorAll('[data-role="stage-row"]')].map(s => s.getAttribute('data-stage-id'));
      assert.deepEqual(drawn, EXPECTED[i].stages, `row ${EXPECTED[i].name} holds exactly the stages it names, in order`);
    });
  } finally { v.dispose(); }
});

test('a click on a row\'s fold button shows its stages: the list loses its hidden attribute and the button reads open', async () => {
  const v = await drawWith(withRows());
  try {
    const r = v.$$(ROWS)[0];
    const fold = r.querySelector('[data-role="fold-row"]');
    assert.ok(fold, 'the first row draws a fold-row button');
    await v.click(fold);
    assert.equal(fold.getAttribute('aria-expanded'), 'true');
    const list = r.querySelector('[data-role="row-stages"]');
    assert.ok(list, 'the first row draws a row-stages list');
    assert.ok(!list.hasAttribute('hidden'), 'the stages of the row are shown after the click');
    assert.equal(list.querySelectorAll('[data-role="stage-row"]').length, 2);
  } finally { v.dispose(); }
});
