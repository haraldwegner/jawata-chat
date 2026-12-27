// R1.2-3 round 3, B1: the stage menu's "Open its findings (N)" and the sprint menu's "Open the findings" open the findings file the
// snapshot names (findings.file). Each shows only where the snapshot holds a findings object; the guard accepts a valid findings
// object and refuses a wrong-typed one.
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

// the marked-two fixture with findings set on its first sprint (28j) and on every stage of that sprint, since the page draws
// the stage rows in their own order and the first row may be any stage; undefined removes the key
function withFindings({ sprintFindings, stageFindings }) {
  const snap = fixture('marked-two.json');
  const sprint = snap.sprints[0];
  if (sprintFindings === undefined) { delete sprint.findings; } else { sprint.findings = sprintFindings; }
  for (const stage of sprint.stages) {
    if (stageFindings === undefined) { delete stage.findings; } else { stage.findings = stageFindings; }
  }
  return snap;
}

async function openSprintMenu(v) {
  const head = v.$('[data-role="sprint-head"]');
  await act(async () => { head.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const menu = v.$('[data-role="sprint-menu"]');
  assert.ok(menu, 'the sprint menu opens');
  return menu;
}

async function openStageMenu(v) {
  const row = v.$('[data-role="stage-row"]');
  await act(async () => { row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const menu = v.$('[data-role="stage-menu"]');
  assert.ok(menu, 'the stage menu opens');
  return menu;
}

test('findings entries: a stage with findings shows Open its findings (3), and a click opens its file once and closes the menu', async () => {
  const opened = [];
  const v = await drawWith(withFindings({ stageFindings: { count: 3, file: '/p/findings-s.tsv' } }), { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openStageMenu(v);
    const item = menu.querySelector('[data-role="open-stage-findings-entry"]');
    assert.ok(item, 'the stage menu holds the findings entry');
    assert.equal(item.textContent, 'Open its findings (3)');
    await act(async () => { item.click(); });
    assert.deepEqual(opened, ['/p/findings-s.tsv'], 'one open message with the stage findings file');
    assert.equal(v.$('[data-role="stage-menu"]'), null, 'the stage menu closes');
  } finally { v.dispose(); }
});

test('findings entries: a stage with no findings key shows no findings entry', async () => {
  const v = await drawWith(withFindings({}));
  try {
    const menu = await openStageMenu(v);
    assert.equal(menu.querySelector('[data-role="open-stage-findings-entry"]'), null, 'no findings entry on a stage without findings');
  } finally { v.dispose(); }
});

test('findings entries: a sprint with findings shows Open the findings, and a click opens its file once and closes the menu', async () => {
  const opened = [];
  const v = await drawWith(withFindings({ sprintFindings: { count: 5, file: '/p/findings-sprint.tsv' } }), { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openSprintMenu(v);
    const item = menu.querySelector('[data-role="open-sprint-findings-entry"]');
    assert.ok(item, 'the sprint menu holds the findings entry');
    assert.equal(item.textContent, 'Open the findings');
    await act(async () => { item.click(); });
    assert.deepEqual(opened, ['/p/findings-sprint.tsv'], 'one open message with the sprint findings file');
    assert.equal(v.$('[data-role="sprint-menu"]'), null, 'the sprint menu closes');
  } finally { v.dispose(); }
});

test('findings entries: a sprint with no findings key shows no findings entry', async () => {
  const v = await drawWith(withFindings({}));
  try {
    const menu = await openSprintMenu(v);
    assert.equal(menu.querySelector('[data-role="open-sprint-findings-entry"]'), null, 'no findings entry on a sprint without findings');
  } finally { v.dispose(); }
});

test('findings entries: a sprint and one of its stages each open their own findings file', async () => {
  const opened = [];
  const v = await drawWith(withFindings({
    sprintFindings: { count: 5, file: '/p/findings-sprint.tsv' },
    stageFindings: { count: 3, file: '/p/findings-s.tsv' },
  }), { onOpen: (p) => opened.push(p) });
  try {
    const sprintMenu = await openSprintMenu(v);
    await act(async () => { sprintMenu.querySelector('[data-role="open-sprint-findings-entry"]').click(); });
    const stageMenu = await openStageMenu(v);
    await act(async () => { stageMenu.querySelector('[data-role="open-stage-findings-entry"]').click(); });
    assert.deepEqual(opened, ['/p/findings-sprint.tsv', '/p/findings-s.tsv'], 'each entry opens its own file, in order');
  } finally { v.dispose(); }
});

test('findings guard: accepts a snapshot whose sprint and stage carry valid findings', () => {
  const snap = withFindings({ sprintFindings: { count: 5, file: '/p/findings-sprint.tsv' }, stageFindings: { count: 3, file: '/p/findings-s.tsv' } });
  assert.equal(isProjectSnapshot(snap), true, 'valid findings on the sprint and the stage are accepted');
});

test('findings guard: refuses a sprint count that is text, a file that is a number, a stage count of 0, and a stage findings null', () => {
  assert.equal(isProjectSnapshot(withFindings({ sprintFindings: { count: '3', file: '/p/a.tsv' } })), false, 'a text sprint count is refused');
  assert.equal(isProjectSnapshot(withFindings({ sprintFindings: { count: 5, file: 7 } })), false, 'a numeric sprint file is refused');
  assert.equal(isProjectSnapshot(withFindings({ stageFindings: { count: 0, file: '/p/a.tsv' } })), false, 'a stage count of 0 is refused');
  assert.equal(isProjectSnapshot(withFindings({ stageFindings: null })), false, 'a null stage findings is refused');
});
