// The project page draws what the snapshot says, with no host running: a DOM in node, and every number read from the fixture itself.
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
const stagesOf = (snapshot) => snapshot.sprints.flatMap(s => s.stages);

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

test('the stage rows come in the fixture order, and each bar reads passed of entered from the fixture numbers', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const stages = stagesOf(snapshot);
  const expectedIds = ['1', '1a', '1b', '2a', '2a_2', '2b', '2b_0', '2b_1', '2b_2', '2c', '2d', '2e', '3', '4'];
  assert.deepEqual(stages.map(s => s.id), expectedIds, 'the fixture holds the 14 stages in that order');
  const v = await shown(snapshot);
  try {
    const rows = v.$$('[data-role="stage-row"]');
    assert.deepEqual(rows.map(r => r.getAttribute('data-stage-id')), expectedIds);
    rows.forEach((row, i) => {
      const bar = stages[i].bar;
      assert.equal(row.querySelector('[data-role="bar-text"]').textContent, `${bar.passed} of ${bar.entered}`, `bar of stage ${stages[i].id}`);
    });
    assert.match(v.$('[data-role="header"]').textContent, new RegExp(snapshot.fileState));
    assert.match(v.$('[data-role="header"]').textContent, new RegExp(snapshot.pushState.reason));
  } finally { v.dispose(); }
});

test('with two marked stages the top action reads Run the marked stages (2), each marked row has the row menu entry, and an unmarked row has none', async () => {
  const snapshot = fixture('marked-two.json');
  const marked = stagesOf(snapshot).filter(s => s.mark);
  assert.equal(marked.length, 2, 'the fixture marks two stages');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="run-marked"]').textContent, 'Run the marked stages (2)');
    for (const stage of marked) {
      const row = v.$(`[data-role="stage-row"][data-stage-id="${stage.id}"]`);
      assert.equal(row.querySelectorAll('[data-role="row-run-marked"]').length, 1, `marked stage ${stage.id} has the menu entry`);
      assert.equal(row.querySelector('[data-role="row-run-marked"]').textContent, 'Run the marked stages (2)');
    }
    const unmarked = stagesOf(snapshot).find(s => !s.mark);
    const row = v.$(`[data-role="stage-row"][data-stage-id="${unmarked.id}"]`);
    assert.equal(row.querySelectorAll('[data-role="row-run-marked"]').length, 0, 'an unmarked stage has no menu entry');
  } finally { v.dispose(); }
});

test('with three marked stages the top action reads Run the marked stages (3)', async () => {
  const snapshot = fixture('marked-three.json');
  assert.equal(stagesOf(snapshot).filter(s => s.mark).length, 3, 'the fixture marks three stages');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="run-marked"]').textContent, 'Run the marked stages (3)');
  } finally { v.dispose(); }
});

test('an empty record shows the empty start, and no top action and no stage row', async () => {
  const snapshot = fixture('empty.json');
  assert.equal(snapshot.sprints.length, 0, 'the fixture holds no sprint');
  const v = await shown(snapshot);
  try {
    assert.match(v.$('[data-role="empty-start"]').textContent, /No sprint yet/);
    assert.equal(v.$('[data-role="empty-start"] button').textContent, 'Start a sprint');
    assert.equal(v.$('[data-role="run-marked"]'), null);
    assert.equal(v.$$('[data-role="stage-row"]').length, 0);
  } finally { v.dispose(); }
});

test('with a waiting release the Waiting for you list holds its row, and the stage row shows release: yes', async () => {
  const snapshot = fixture('release-waiting.json');
  assert.ok(snapshot.waitingForYou.length >= 1, 'the fixture holds a waiting row');
  const waiting = snapshot.waitingForYou[0];
  const v = await shown(snapshot);
  try {
    const items = v.$$('[data-role="waiting-row"]');
    assert.equal(items.length, snapshot.waitingForYou.length);
    assert.match(items[0].textContent, new RegExp(`${waiting.sprint}.*${waiting.stage}.*ready to release`));
    const row = v.$(`[data-role="stage-row"][data-stage-id="${waiting.stage}"]`);
    assert.equal(row.querySelector('[data-role="release"]').textContent, 'release: yes');
  } finally { v.dispose(); }
});

test('a not-in-the-record count of 2 with two plan ids folds as Not in the record yet (2) and holds both ids, and a count of 0 has no such line', async () => {
  const base = fixture('marked-two.json');
  const withTwo = { ...base, notInTheRecordYet: { count: 2, plans: [
    { id: 'plan-loose-1', name: 'a loose plan', passed: 0, entered: 0 },
    { id: 'plan-loose-2', name: 'another loose plan', passed: 0, entered: 0 },
  ] } };
  const v = await shown(withTwo);
  try {
    const line = v.$('[data-role="not-in-record"]');
    assert.equal(line.tagName, 'DETAILS', 'the line folds');
    assert.equal(line.querySelector('summary').textContent, 'Not in the record yet (2)');
    const body = line.textContent;
    assert.match(body, /plan-loose-1/);
    assert.match(body, /plan-loose-2/);
  } finally { v.dispose(); }
  const none = await shown(base);
  try {
    assert.equal(base.notInTheRecordYet.count, 0, 'the fixture holds none');
    assert.equal(none.$('[data-role="not-in-record"]'), null);
  } finally { none.dispose(); }
});

test('the same snapshot drawn twice gives the same text', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const first = await shown(snapshot);
  const second = await shown(snapshot);
  try {
    assert.equal(second.container.textContent, first.container.textContent);
    assert.ok(first.container.textContent.length > 0, 'the page draws something');
  } finally { first.dispose(); second.dispose(); }
});
