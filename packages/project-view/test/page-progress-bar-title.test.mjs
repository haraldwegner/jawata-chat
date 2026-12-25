// The mouseover of every progress bar (ruling 4, ruling 41): the bar of the sprint's whole and the bar of a deliverable row each read
// "<passed> of <total> steps passed", and when the engine says the count changed (changedAt set) they add the clause from changedAt and
// changedBy ("; 3 added on 2026-12-20"). The title is built from the counts and the change fields, never from the engine's said sentence.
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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

// Draws the sprint whole with the given change fields and returns the title of its bar.
async function wholeTitle(whole) {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].whole = { percent: 40, said: 'engine words for the whole', ...whole };
  const page = await drawWith(snapshot);
  try {
    const bar = page.$('[data-role="sprint-whole"] [data-role="progress-bar"]');
    assert.ok(bar !== null, 'the sprint whole draws its bar');
    return bar.getAttribute('title');
  } finally {
    page.dispose();
  }
}

// Draws one deliverable row with the given change fields and returns the title of its bar.
async function rowTitle(fields) {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = [row({ row: 'deliverable', name: 'D1', percent: 40, said: 'engine words for the row', stages: ['1'], ...fields })];
  const page = await drawWith(snapshot);
  try {
    const bar = page.$('[data-role="progress-row"][data-name="D1"] [data-role="progress-bar"]');
    assert.ok(bar !== null, 'the deliverable row draws its bar');
    return bar.getAttribute('title');
  } finally {
    page.dispose();
  }
}

test('the whole bar with changedAt set and changedBy 3 reads "12 of 18 steps passed; 3 added on 2026-12-20"', async () => {
  const title = await wholeTitle({ passed: 12, total: 18, changedAt: '2026-12-20T10:00:00Z', changedBy: 3 });
  assert.equal(title, '12 of 18 steps passed; 3 added on 2026-12-20');
});

test('the row bar with changedAt set and changedBy 3 reads "12 of 18 steps passed; 3 added on 2026-12-20"', async () => {
  const title = await rowTitle({ passed: 12, total: 18, changedAt: '2026-12-20T10:00:00Z', changedBy: 3 });
  assert.equal(title, '12 of 18 steps passed; 3 added on 2026-12-20');
});

test('the whole bar with changedBy -2 reads "12 of 18 steps passed; 2 removed on 2026-12-20"', async () => {
  const title = await wholeTitle({ passed: 12, total: 18, changedAt: '2026-12-20T10:00:00Z', changedBy: -2 });
  assert.equal(title, '12 of 18 steps passed; 2 removed on 2026-12-20');
});

test('the whole bar with changedBy null and changedAt set reads "12 of 18 steps passed; changed on 2026-12-20"', async () => {
  const title = await wholeTitle({ passed: 12, total: 18, changedAt: '2026-12-20T10:00:00Z', changedBy: null });
  assert.equal(title, '12 of 18 steps passed; changed on 2026-12-20');
});

test('the bar of the sprint whole and the bar of a deliverable row with no change read "12 of 30 steps passed" and never the words of said', async () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].whole = { passed: 12, total: 30, percent: 40, changedAt: null, changedBy: null, said: 'engine words for the whole' };
  snapshot.sprints[0].progress = [row({ row: 'deliverable', name: 'D1', passed: 12, total: 30, percent: 40, said: 'engine words for the row', stages: ['1'] })];
  const page = await drawWith(snapshot);
  try {
    const wholeBar = page.$('[data-role="sprint-whole"] [data-role="progress-bar"]');
    assert.ok(wholeBar !== null, 'the sprint whole draws its bar');
    assert.equal(wholeBar.getAttribute('title'), '12 of 30 steps passed', 'the whole bar reads the counts');
    const rowBar = page.$('[data-role="progress-row"][data-name="D1"] [data-role="progress-bar"]');
    assert.ok(rowBar !== null, 'the deliverable row draws its bar');
    assert.equal(rowBar.getAttribute('title'), '12 of 30 steps passed', 'the row bar reads the counts');
    assert.ok(!wholeBar.getAttribute('title').includes('engine words'), 'no title carries the words of said');
    assert.ok(!rowBar.getAttribute('title').includes('engine words'), 'no title carries the words of said');
  } finally {
    page.dispose();
  }
});
