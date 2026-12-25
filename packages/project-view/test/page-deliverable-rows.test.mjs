// The sprint's deliverable rows (PM12): each row of sprint.progress is drawn as a progress-row with its name, its drawn bar, the
// record's percentage when it is not null and a progress-count "<passed> of <total>"; the plain deliverables list is not drawn (C52).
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

async function drawWith(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const ROWS = [
  row({ row: 'deliverable', name: 'D1', passed: 3, total: 4, percent: 75, said: '3 of 4 steps', stages: ['1'] }),
  row({ row: 'deliverable', name: 'D2', passed: 0, total: 5, percent: null, said: '0 of 5 steps', stages: ['1a'] }),
];

function snapshotWithRows(rows) {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = rows;
  snapshot.sprints[0].whole = { passed: 3, total: 9, percent: 33, changedAt: null, changedBy: null, said: '3 of 9 steps' };
  snapshot.sprints[0].stages = [];
  snapshot.sprints[0].deliverables = ['plans/deliverable-one.md'];
  return snapshot;
}

test('two deliverable rows draw two progress-rows, each with its name, its drawn bar and its count "<passed> of <total>"', async () => {
  const page = await drawWith(snapshotWithRows(ROWS));
  try {
    const rows = page.$$('[data-role="progress-row"]');
    assert.equal(rows.length, 2, 'two progress-row elements');
    const first = rows[0];
    assert.equal(first.getAttribute('data-name'), 'D1');
    assert.ok(first.querySelector('[data-role="progress-bar"]') !== null, 'the first row draws its bar');
    assert.equal(first.querySelector('[data-role="progress-count"]')?.textContent, '3 of 4', 'the first row counts 3 of 4');
    assert.equal(first.querySelector('[data-role="progress-percent"]')?.textContent, '75%', 'the first row shows its percentage');
    assert.equal(rows[1].querySelector('[data-role="progress-count"]')?.textContent, '0 of 5', 'the second row counts 0 of 5');
  } finally {
    page.dispose();
  }
});

test('the deliverables-fixes-additions record draws alpha and beta as rows, each with a bar, its count and its percent', async () => {
  const page = await drawWith(fixture('deliverables-fixes-additions.json'));
  try {
    const alpha = page.$('[data-role="progress-row"][data-name="alpha"]');
    const beta = page.$('[data-role="progress-row"][data-name="beta"]');
    assert.ok(alpha && beta, 'the alpha and beta rows are drawn');
    assert.ok(alpha.querySelector('[data-role="progress-bar"]') !== null, 'alpha draws its bar');
    assert.equal(alpha.querySelector('[data-role="progress-count"]')?.textContent, '5 of 8', 'alpha counts 5 of 8');
    assert.equal(alpha.querySelector('[data-role="progress-percent"]')?.textContent, '62%', 'alpha shows 62%');
    assert.ok(beta.querySelector('[data-role="progress-bar"]') !== null, 'beta draws its bar');
    assert.equal(beta.querySelector('[data-role="progress-count"]')?.textContent, '2 of 6', 'beta counts 2 of 6');
    assert.equal(beta.querySelector('[data-role="progress-percent"]')?.textContent, '33%', 'beta shows 33%');
  } finally {
    page.dispose();
  }
});

test('a row whose percent is null draws no percentage', async () => {
  const page = await drawWith(snapshotWithRows(ROWS));
  try {
    const rows = page.$$('[data-role="progress-row"]');
    assert.equal(rows.length, 2, 'two progress-row elements, so the null row is drawn');
    assert.ok(rows[1].querySelector('[data-role="progress-percent"]') === null, 'no percentage on a row whose percent is null');
  } finally {
    page.dispose();
  }
});

test('the plain deliverables list is not drawn', async () => {
  const page = await drawWith(snapshotWithRows(ROWS));
  try {
    assert.equal(page.$$('[data-role="progress-row"]').length, 2, 'the rows are drawn, so the page is up');
    assert.ok(page.$('[data-role="deliverables"]') === null, 'no plain deliverables list is drawn');
  } finally {
    page.dispose();
  }
});
