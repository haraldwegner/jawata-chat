// T6c1 (R1.2-3): a stage row folds its title, its no-plan sentence, its audit word, its imported reading and its release mark into mouseovers.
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

// A snapshot with one open sprint of one stage: the stage is the base fixture's first stage, changed by the patch.
function oneStage(stagePatch, sprintPatch = {}) {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0];
  const stage = { ...sprint.stages[0], ...stagePatch };
  return { ...snapshot, closed: [], sprints: [{ ...sprint, name: '28i', standing: 'open', ...sprintPatch, stages: [stage] }] };
}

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

test('(1) a stage row holds a stage-id whose title is the stage title, and no stage-title element', async () => {
  const v = await drawWith(oneStage({ id: '1', title: 'Fold the row' }));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row, 'the snapshot draws one stage row');
    const id = row.querySelector('[data-role="stage-id"]');
    assert.ok(id, 'the row holds a stage-id element');
    assert.equal(id.getAttribute('title'), 'Fold the row', 'the stage-id carries the stage title as its mouseover');
    assert.ok(row.querySelector('[data-role="stage-title"]') === null, 'the row draws no stage-title element');
  } finally { v.dispose(); }
});

test('(2) a stage with a no-plan sentence draws no no-plan element and the row text does not contain it', async () => {
  const v = await drawWith(oneStage({ id: '1', noPlan: '28i has no plan yet' }));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row, 'the snapshot draws one stage row');
    assert.ok(row.querySelector('[data-role="no-plan"]') === null, 'the row draws no no-plan element');
    assert.ok(!row.textContent.includes('no plan yet'), 'the row text does not contain "no plan yet"');
  } finally { v.dispose(); }
});

test('(3) a checkpoint stage with a missing audit reads ◇ C1 with the audit text in its mouseover and draws no checkpoint-audit', async () => {
  const text = 'audit missing for C1';
  const v = await drawWith(oneStage({ id: '1', checkpoint: 'C1', audit: { state: 'missing', text } }));
  try {
    const row = v.$('[data-role="stage-row"]');
    const mark = row.querySelector('[data-role="checkpoint-mark"]');
    assert.ok(mark, 'the row holds a checkpoint-mark');
    assert.equal(mark.textContent, '◇', 'an audit in state missing reads as the hollow mark alone (T2a: was ◇ C1)');
    assert.ok(mark.getAttribute('title').endsWith(text), 'the mark title ends with the audit text');
    assert.ok(mark.getAttribute('title').startsWith('Ends in checkpoint C1: audited before its release.'), 'the mark title keeps the old reading first');
    assert.ok(row.querySelector('[data-role="checkpoint-audit"]') === null, 'the row draws no checkpoint-audit element');
  } finally { v.dispose(); }
});

test('(3b) a checkpoint stage with a signed audit reads ◆ C1 with the plain title', async () => {
  const v = await drawWith(oneStage({ id: '1', checkpoint: 'C1', audit: { state: 'signed', text: 'audit signed for C1' } }));
  try {
    const mark = v.$('[data-role="stage-row"]').querySelector('[data-role="checkpoint-mark"]');
    assert.ok(mark, 'the row holds a checkpoint-mark');
    assert.equal(mark.textContent, '◆', 'a signed audit reads as the filled mark alone (T2a: was ◆ C1)');
    assert.equal(mark.getAttribute('title'), 'Ends in checkpoint C1: audited before its release.', 'a signed audit keeps the plain title');
  } finally { v.dispose(); }
});

test('(4) an imported finished stage draws no imported-not-seen-run element and its bar title says jawata did not see the checks run', async () => {
  const v = await drawWith(oneStage({ id: '1', bar: { passed: 2, entered: 2 } }, { standing: 'imported' }));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row.querySelector('[data-role="imported-not-seen-run"]') === null, 'the row draws no imported-not-seen-run element');
    const bar = row.querySelector('[data-role="bar"]');
    assert.ok(bar.getAttribute('title').includes('jawata did not see these checks run.'), 'the bar title carries the imported words');
    assert.ok(bar.getAttribute('title').startsWith('2 of 2 steps passed'), 'the bar title starts with the count (T2a: was checks passed)');
  } finally { v.dispose(); }
});

test('(4b) an imported stage that is not finished has the plain bar title', async () => {
  const v = await drawWith(oneStage({ id: '1', bar: { passed: 1, entered: 2 } }, { standing: 'imported' }));
  try {
    const bar = v.$('[data-role="stage-row"]').querySelector('[data-role="bar"]');
    assert.equal(bar.getAttribute('title'), '1 of 2 steps passed', 'a stage not importedDone has the plain bar title (T2a: was checks passed)');
  } finally { v.dispose(); }
});

test('(5) a stage with a release of its own draws no release-mark element', async () => {
  const v = await drawWith(oneStage({ id: '1', release: { row: true } }));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row.querySelector('[data-role="release-mark"]') === null, 'the row draws no release-mark element');
  } finally { v.dispose(); }
});
