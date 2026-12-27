// R1.2-3 Task D: a deliverable named Dogfood draws as a progress row of the sprint, as frame 1 of mock-up v2 shows it (0 of 14, 0%).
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

// stages-28h-bugfixes.json whose first sprint holds the given progress rows.
const withRows = (rows) => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = rows;
  return snapshot;
};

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

const ROWS = '[data-role="progress"] [data-role="progress-row"]';
const dogfoodOf = (v) => v.$(`${ROWS}[data-name="Dogfood"]`);

test('a deliverable named Dogfood with 0 of 14 draws one progress row with its name, the count 0 of 14, the text 0% and a fill of 0%', async () => {
  const v = await drawWith(withRows([
    row({ row: 'deliverable', name: 'Dogfood', passed: 0, total: 14, percent: 0, said: '0 of 14 steps' }),
  ]));
  try {
    const rows = v.$$(ROWS);
    assert.equal(rows.length, 1, 'one progress row is drawn');
    const li = dogfoodOf(v);
    assert.ok(li, 'the row is the Dogfood deliverable');
    assert.equal(li.getAttribute('data-row'), 'deliverable', 'the row kind is deliverable');
    assert.equal(li.querySelector('[data-role="progress-name"]').textContent, 'Dogfood', 'the name reads Dogfood');
    assert.equal(li.querySelector('[data-role="progress-count"]').textContent, '0 of 14', 'the count reads 0 of 14');
    assert.equal(li.querySelector('[data-role="progress-percent"]').textContent, '0%', 'the percent text reads 0%');
    const bars = li.querySelectorAll('[data-role="progress-bar"]');
    assert.equal(bars.length, 1, 'the row holds exactly one progress bar');
    const fill = bars[0].querySelector('[data-role="progress-track"] [data-role="progress-fill"]');
    assert.ok(fill, 'the bar holds a fill inside a track');
    assert.equal(fill.style.width, '0%', 'the fill width is 0%');
  } finally { v.dispose(); }
});

test('with 7 of 14 at percent 50 the same Dogfood row draws the count 7 of 14, the text 50% and a fill of 50%', async () => {
  const v = await drawWith(withRows([
    row({ row: 'deliverable', name: 'Dogfood', passed: 7, total: 14, percent: 50, said: '7 of 14 steps' }),
  ]));
  try {
    const li = dogfoodOf(v);
    assert.ok(li, 'the row is the Dogfood deliverable');
    assert.equal(li.querySelector('[data-role="progress-count"]').textContent, '7 of 14', 'the count reads 7 of 14');
    assert.equal(li.querySelector('[data-role="progress-percent"]').textContent, '50%', 'the percent text reads 50%');
    const fill = li.querySelector('[data-role="progress-bar"] [data-role="progress-track"] [data-role="progress-fill"]');
    assert.equal(fill.style.width, '50%', 'the fill width is 50%');
  } finally { v.dispose(); }
});

test('the Dogfood row sits between the Spec deliverable and the Fixes row in the engine order, and with no stages it holds no stage row', async () => {
  const v = await drawWith(withRows([
    row({ row: 'deliverable', name: 'Spec', passed: 3, total: 4, percent: 75, said: '3 of 4 steps', stages: ['1'] }),
    row({ row: 'deliverable', name: 'Dogfood', passed: 0, total: 14, percent: 0, said: '0 of 14 steps', stages: [] }),
    row({ row: 'fixes', name: 'Fixes', passed: 1, total: 2, percent: 50, said: '1 of 2 steps', stages: ['2a'] }),
  ]));
  try {
    const names = v.$$(ROWS).map(r => r.getAttribute('data-name'));
    assert.deepEqual(names, ['Spec', 'Dogfood', 'Fixes'], 'the rows come in the engine order');
    const li = dogfoodOf(v);
    assert.ok(li, 'the Dogfood row is drawn');
    assert.equal(li.querySelectorAll('[data-role="row-stages"] [data-role="stage-row"]').length, 0, 'the Dogfood row holds no stage row');
  } finally { v.dispose(); }
});
