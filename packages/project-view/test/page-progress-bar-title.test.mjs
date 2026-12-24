// The mouseover of every progress bar (ruling 4): the bar of the sprint's whole and the bar of a deliverable row each read
// "<passed> of <total> steps passed", built from the counts and not from the engine's said sentence.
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

test('the bar of the sprint whole and the bar of a deliverable row each read "12 of 30 steps passed"', async () => {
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
  } finally {
    page.dispose();
  }
});
