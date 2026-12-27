// The fixes row and the release row (M18, M31): a progress holding a fixes row and a release row draws exactly one fixes row and one
// release row, in the engine's order, the release row after the deliverable rows; each drawn row carries its count.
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
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the deliverables-fixes-additions record draws its fixes row with a bar, the count 3 of 4 and 75%', async () => {
  const page = await drawWith(fixture('deliverables-fixes-additions.json'));
  try {
    const fixes = page.$$('[data-role="progress-row"][data-row="fixes"]');
    assert.equal(fixes.length, 1, 'exactly one fixes row');
    assert.ok(fixes[0].querySelector('[data-role="progress-bar"]') !== null, 'the fixes row draws its bar');
    assert.equal(fixes[0].querySelector('[data-role="progress-count"]')?.textContent, '3 of 4', 'the fixes row counts 3 of 4');
    assert.equal(fixes[0].querySelector('[data-role="progress-percent"]')?.textContent, '75%', 'the fixes row shows 75%');
  } finally {
    page.dispose();
  }
});

test('the closed-startup-missing record draws its release row with a bar and the count 0 of 1', async () => {
  const page = await drawWith(fixture('closed-startup-missing.json'));
  try {
    const release = page.$$('[data-role="progress-row"][data-row="release"]');
    assert.equal(release.length, 1, 'exactly one release row');
    assert.ok(release[0].querySelector('[data-role="progress-bar"]') !== null, 'the release row draws its bar');
    assert.equal(release[0].querySelector('[data-role="progress-count"]')?.textContent, '0 of 1', 'the release row counts 0 of 1');
  } finally {
    page.dispose();
  }
});

test('a fixes row and a release row draw one each, in the engine order, the release after the deliverables, each with its count', async () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = [
    row({ row: 'deliverable', name: 'D1', passed: 2, total: 4, percent: 50, said: '2 of 4 steps', stages: ['1'] }),
    row({ row: 'fixes', name: 'Fixes', passed: 1, total: 3, percent: 33, said: '1 of 3 steps', stages: ['2a'] }),
    row({ row: 'release', name: 'Release', passed: 0, total: 2, percent: 0, said: '0 of 2 steps', stages: ['2b'] }),
  ];
  const page = await drawWith(snapshot);
  try {
    const rows = page.$$('[data-role="progress-row"]');
    assert.equal(rows.length, 3, 'three progress rows are drawn');
    assert.deepEqual(rows.map(r => r.getAttribute('data-row')), ['release', 'deliverable', 'fixes'], 'the release row stands in the stage list before the progress list; the others stand in engine order');
    assert.equal(page.$$('[data-role="progress-row"][data-row="fixes"]').length, 1, 'exactly one fixes row');
    assert.equal(page.$$('[data-role="progress-row"][data-row="release"]').length, 1, 'exactly one release row');
    assert.equal(rows[2].querySelector('[data-role="progress-count"]')?.textContent, '1 of 3', 'the fixes row counts 1 of 3');
    assert.equal(rows[0].querySelector('[data-role="progress-count"]')?.textContent, '0 of 2', 'the release row counts 0 of 2');
  } finally {
    page.dispose();
  }
});
