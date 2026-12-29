// The figures the project page draws are the record's own fields: each row's passed of total, its percent and its bar, and the sprint's
// whole percent, bar and mouseover. The page computes none of them; a planted figure drawn from outside the record is reported.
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
const copy = (snapshot) => JSON.parse(JSON.stringify(snapshot));

async function shown(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectView, { snapshot })); });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

// the mouseover of a sprint's whole, as the record's fields say it: the counts, and the change clause when changedAt is set
function wholeTitle(whole) {
  const base = `${whole.passed} of ${whole.total} steps passed`;
  if (!whole.changedAt) { return base; }
  const date = whole.changedAt.slice(0, 10);
  if (whole.changedBy === null) { return `${base}; changed on ${date}`; }
  if (whole.changedBy >= 0) { return `${base}; ${whole.changedBy} added on ${date}`; }
  return `${base}; ${-whole.changedBy} removed on ${date}`;
}

// every drawn figure of the page that differs from its record field; an empty list is a page that draws the record
function mismatches(v, snapshot) {
  const bad = [];
  for (const sprint of snapshot.sprints) {
    const section = v.$(`[data-role="sprint"][data-sprint="${sprint.name}"]`);
    if (!section) { bad.push(`sprint ${sprint.name} is not drawn`); continue; }
    for (const row of (sprint.progress ?? []).filter(r => r.row !== 'unplaced')) {
      const li = [...section.querySelectorAll('[data-role="progress-row"]')]
        .find(l => l.getAttribute('data-row') === row.row && l.getAttribute('data-name') === row.name);
      if (!li) { bad.push(`row ${sprint.name}/${row.row}/${row.name} is not drawn`); continue; }
      const count = li.querySelector('[data-role="progress-count"]').textContent;
      if (count !== `${row.passed} of ${row.total}`) { bad.push(`count of ${row.name}: ${count}`); }
      const pct = li.querySelector('[data-role="progress-percent"]');
      if (row.percent === null ? pct !== null : pct?.textContent !== `${row.percent}%`) { bad.push(`percent of ${row.name}`); }
      const fill = li.querySelector('[data-role="progress-fill"]').style.width;
      if (fill !== `${row.percent ?? 0}%`) { bad.push(`bar of ${row.name}: ${fill}`); }
    }
    if (sprint.whole) {
      const w = section.querySelector('[data-role="sprint-whole"]');
      const pct = w.querySelector('[data-role="progress-percent"]');
      if (sprint.whole.percent === null ? pct !== null : pct?.textContent !== `${sprint.whole.percent}%`) { bad.push(`whole percent of ${sprint.name}`); }
      const fill = w.querySelector('[data-role="progress-fill"]').style.width;
      if (fill !== `${sprint.whole.percent ?? 0}%`) { bad.push(`whole bar of ${sprint.name}: ${fill}`); }
      const title = w.querySelector('[data-role="progress-bar"]').getAttribute('title');
      if (title !== wholeTitle(sprint.whole)) { bad.push(`whole mouseover of ${sprint.name}: ${title}`); }
    }
  }
  return bad;
}

// the first row of the first sprint that has one drawn (not the unplaced row)
function firstRowOf(snapshot) {
  for (const sprint of snapshot.sprints) {
    const row = (sprint.progress ?? []).find(r => r.row !== 'unplaced');
    if (row) { return { sprint, row }; }
  }
  throw new Error('the state holds no drawn progress row');
}

test('over the deliverable and the release fixtures every drawn figure equals its record field', async () => {
  for (const name of ['deliverables-fixes-additions.json', 'release-states.json']) {
    const snapshot = fixture(name);
    const v = await shown(snapshot);
    try {
      assert.deepEqual(mismatches(v, snapshot), [], `drawn figures against the record of ${name}`);
    } finally { v.dispose(); }
  }
});

test('a row of passed 2, total 3, percent 66 is drawn as 66 percent, bar width 66 (a rounding up to 67 is red)', async () => {
  const snapshot = copy(fixture('marked-two.json'));
  const { row } = firstRowOf(snapshot);
  row.passed = 2; row.total = 3; row.percent = 66;
  const v = await shown(snapshot);
  try {
    const li = v.$$('[data-role="progress-row"]').find(l => l.getAttribute('data-name') === row.name);
    assert.equal(li.querySelector('[data-role="progress-percent"]').textContent, '66%');
    assert.equal(li.querySelector('[data-role="progress-fill"]').style.width, '66%');
    assert.deepEqual(mismatches(v, snapshot), []);
  } finally { v.dispose(); }
});

test('a row whose percent is 41 while passed and total say 2 of 3 is drawn as 41 (the page computes no percent of its own)', async () => {
  const snapshot = copy(fixture('marked-two.json'));
  const { row } = firstRowOf(snapshot);
  row.passed = 2; row.total = 3; row.percent = 41;
  const v = await shown(snapshot);
  try {
    const li = v.$$('[data-role="progress-row"]').find(l => l.getAttribute('data-name') === row.name);
    assert.equal(li.querySelector('[data-role="progress-percent"]').textContent, '41%');
    assert.equal(li.querySelector('[data-role="progress-fill"]').style.width, '41%');
    assert.deepEqual(mismatches(v, snapshot), []);
  } finally { v.dispose(); }
});

test('PLANTED: a page on which one drawn figure is replaced by the constant 50 after drawing is reported as a difference', async () => {
  const snapshot = fixture('marked-two.json');
  const v = await shown(snapshot);
  try {
    assert.deepEqual(mismatches(v, snapshot), [], 'the page as drawn matches the record before the plant');
    const figure = v.$('[data-role="progress-percent"]');
    assert.ok(figure, 'the state has a drawn percent to plant on');
    figure.textContent = '50%';
    assert.notDeepEqual(mismatches(v, snapshot), [], 'the planted constant is reported');
  } finally { v.dispose(); }
});
