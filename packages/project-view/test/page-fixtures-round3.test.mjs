// R1.2-3 round 3, B4: the round-3 fixtures. findings-ledger.json carries the findings counts of sprint 28s and its stages;
// release-states.json carries the releaseState word of the release row. Six earlier states carry a releaseState on their release row.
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

const { ProjectView, isProjectSnapshot } = await import('../dist/index.js');
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const FINDINGS_FILE = '/home/me/fixture/findings-ledger/findings-28s.tsv';

function sprintsOf(data) {
  return data.sprints ?? data.snapshot?.sprints ?? [];
}

function releaseRowOf(sprint) {
  return (sprint.progress ?? sprint.progressRows ?? []).find((row) => row.row === 'release');
}

async function openMenu(view, target, menuRole) {
  await act(async () => {
    target.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  });
  return view.$(`[data-role="${menuRole}"]`);
}

test('(a) findings-ledger.json and release-states.json are accepted by isProjectSnapshot', () => {
  assert.equal(isProjectSnapshot(fixture('findings-ledger.json')), true);
  assert.equal(isProjectSnapshot(fixture('release-states.json')), true);
});

test('(b) findings-ledger.json holds the sprint 28s findings count and file, and the stage counts', () => {
  const data = fixture('findings-ledger.json');
  const sprint = sprintsOf(data).find((s) => s.name === '28s');
  assert.ok(sprint, 'sprint 28s is present');
  assert.deepEqual({ count: sprint.findings.count, file: sprint.findings.file }, { count: 6, file: FINDINGS_FILE });
  const stages = sprint.stages;
  const stage1 = stages.find((s) => String(s.id) === '1');
  const stage2 = stages.find((s) => String(s.id) === '2');
  const stage3 = stages.find((s) => String(s.id) === '3');
  assert.deepEqual({ count: stage1.findings.count, file: stage1.findings.file }, { count: 4, file: FINDINGS_FILE });
  assert.deepEqual({ count: stage2.findings.count, file: stage2.findings.file }, { count: 2, file: FINDINGS_FILE });
  assert.equal('findings' in stage3, false);
});

test('(c) the page drawn from findings-ledger.json shows the findings entries with their counts, and stage 2 opens the file', async () => {
  const data = fixture('findings-ledger.json');
  const picked = [];
  const view = await drawWith(data, { onOpen: (file) => picked.push(file) });
  try {
    const sprint = view.$('[data-role="sprint"][data-sprint="28s"]');
    assert.ok(sprint, 'sprint 28s is drawn');
    const stageMenu1 = await openMenu(view, sprint.querySelector('[data-role="stage-row"][data-stage-id="1"]'), 'stage-menu');
    assert.equal(stageMenu1.querySelector('[data-role="open-stage-findings-entry"]').textContent, 'Open its findings (4)');
    const stageRow2 = sprint.querySelector('[data-role="stage-row"][data-stage-id="2"]');
    const stageMenu2 = await openMenu(view, stageRow2, 'stage-menu');
    const entry2 = stageMenu2.querySelector('[data-role="open-stage-findings-entry"]');
    assert.equal(entry2.textContent, 'Open its findings (2)');
    const stageRow3 = sprint.querySelector('[data-role="stage-row"][data-stage-id="3"]');
    const stageMenu3 = await openMenu(view, stageRow3, 'stage-menu');
    assert.equal(stageMenu3.querySelector('[data-role="open-stage-findings-entry"]'), null);
    const sprintMenu = await openMenu(view, sprint.querySelector('[data-role="sprint-head"]'), 'sprint-menu');
    assert.equal(sprintMenu.querySelector('[data-role="open-sprint-findings-entry"]').textContent, 'Open the findings');
    const reopened2 = await openMenu(view, stageRow2, 'stage-menu');
    await act(async () => { reopened2.querySelector('[data-role="open-stage-findings-entry"]').click(); });
    assert.deepEqual(picked, [FINDINGS_FILE]);
  } finally {
    view.dispose();
  }
});

test('(d) the page drawn from release-states.json shows the release word of 28t, 28v and 28u', async () => {
  const data = fixture('release-states.json');
  const view = await drawWith(data);
  try {
    const word = (sprintName) => view
      .$(`[data-role="sprint"][data-sprint="${sprintName}"]`)
      .querySelector('[data-role="progress-row"][data-row="release"] [data-role="release-state"]')
      .textContent;
    assert.equal(word('28t'), 'released');
    assert.equal(word('28v'), 'after 2a');
    assert.equal(word('28u'), 'waits for you');
  } finally {
    view.dispose();
  }
});

const CHANGED = [
  ['closed-startup-missing.json', 'waits for you'],
  ['marked-three.json', 'after 3'],
  ['marked-two.json', 'after 3'],
  ['release-waiting.json', 'waits for you'],
  ['single-paused.json', 'after 3'],
  ['stages-28h-bugfixes.json', 'waits for you'],
];

for (const [name, word] of CHANGED) {
  test(`(e) ${name}: every release row holds a releaseState, and one of them reads "${word}"`, () => {
    const releaseRows = sprintsOf(fixture(name))
      .map(releaseRowOf)
      .filter(Boolean);
    assert.ok(releaseRows.length > 0, 'the state holds at least one release row');
    for (const row of releaseRows) {
      assert.equal(typeof row.releaseState, 'string');
      assert.notEqual(row.releaseState, '');
    }
    assert.ok(releaseRows.some((row) => row.releaseState === word), `one release row reads "${word}"`);
  });
}
