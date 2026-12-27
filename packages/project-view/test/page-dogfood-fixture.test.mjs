// R1.2-3 Part B: the engine's dogfood-row.json reaches the page, and the page draws the Dogfood row from it as the engine wrote it.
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

// The engine's own figures for the Dogfood row of sprint 28w, read from the file so they cannot drift from the page.
const engineDogfood = () => {
  const snapshot = fixture('dogfood-row.json');
  const sprint = snapshot.sprints.find((s) => s.name === '28w');
  assert.ok(sprint, 'the file holds sprint 28w');
  const entry = sprint.progress.find((r) => r.row === 'deliverable' && r.name === 'Dogfood');
  assert.ok(entry, 'the file holds the Dogfood deliverable row of 28w');
  return { snapshot, entry };
};

test('the page drawn from dogfood-row.json draws exactly one progress row named Dogfood with data-row deliverable', async () => {
  const { snapshot } = engineDogfood();
  const v = await drawWith(snapshot);
  try {
    const dogfood = v.$$(ROWS).filter((li) => li.getAttribute('data-name') === 'Dogfood');
    assert.equal(dogfood.length, 1, 'exactly one Dogfood progress row is drawn');
    assert.equal(dogfood[0].getAttribute('data-row'), 'deliverable', 'the row kind is deliverable');
  } finally { v.dispose(); }
});

test('the Dogfood row holds exactly one progress-bar whose progress-track is its parent and whose progress-fill is 35% wide', async () => {
  const { snapshot } = engineDogfood();
  const v = await drawWith(snapshot);
  try {
    const li = v.$$(ROWS).find((x) => x.getAttribute('data-name') === 'Dogfood');
    assert.ok(li, 'the Dogfood row is drawn');
    const bars = [...li.querySelectorAll('[data-role="progress-bar"]')];
    assert.equal(bars.length, 1, 'the row holds one progress bar');
    const fill = bars[0].querySelector('[data-role="progress-fill"]');
    assert.ok(fill, 'the bar holds a fill');
    assert.equal(fill.parentElement.getAttribute('data-role'), 'progress-track', 'the fill sits in the progress track');
    assert.equal(fill.parentElement.parentElement, bars[0], 'the track is the bar\'s own child');
    assert.equal(fill.style.width, '35%', 'the fill is 35% wide');
  } finally { v.dispose(); }
});

test('the Dogfood row reads 5 of 14 and 35%, the same figures the engine file holds for it', async () => {
  const { snapshot, entry } = engineDogfood();
  assert.equal(entry.passed, 5, 'the file holds 5 passed');
  assert.equal(entry.total, 14, 'the file holds 14 in total');
  assert.equal(entry.percent, 35, 'the file holds 35 percent');
  const v = await drawWith(snapshot);
  try {
    const li = v.$$(ROWS).find((x) => x.getAttribute('data-name') === 'Dogfood');
    assert.ok(li, 'the Dogfood row is drawn');
    assert.equal(li.querySelector('[data-role="progress-count"]').textContent, '5 of 14', 'the count reads 5 of 14');
    assert.equal(li.querySelector('[data-role="progress-percent"]').textContent, '35%', 'the percent reads 35%');
  } finally { v.dispose(); }
});

test('the row the page draws is the one the file names: passed, total and percent agree with the file entry', async () => {
  const { snapshot, entry } = engineDogfood();
  const v = await drawWith(snapshot);
  try {
    const li = v.$$(ROWS).find((x) => x.getAttribute('data-name') === 'Dogfood');
    assert.ok(li, 'the Dogfood row is drawn');
    const count = li.querySelector('[data-role="progress-count"]').textContent;
    assert.equal(count, `${entry.passed} of ${entry.total}`, 'the drawn count is the file\'s passed of total');
    assert.equal(li.querySelector('[data-role="progress-percent"]').textContent, `${entry.percent}%`, 'the drawn percent is the file\'s percent');
  } finally { v.dispose(); }
});
