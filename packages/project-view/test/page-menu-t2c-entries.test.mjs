// T2c (R1.2-3 round 2): the stage menu opens the stage in its plan; the sprint menu opens the sprint
// document and the plan, each with one click to the host's open message; the sprint menu offers Unmark
// whenever a stage is marked and Mark whenever a stage is not.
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

// one sprint of five stages with the given marks; stages 1 to 5 sit in phase "one" whose plan is plans/one.md;
// the sprint's SPEC document step names specs/28j-spec.md
function sprintWith(marks) {
  const snap = fixture('marked-two.json');
  const sprint = snap.sprints[0];
  const base = structuredClone(sprint.stages[0]);
  sprint.stages = marks.map((mark, i) => ({ ...structuredClone(base), id: String(i + 1), order: i + 1, title: `Stage ${i + 1}`, mark, phase: 'one' }));
  sprint.phases = [{ name: 'one', plan: 'plans/one.md', approved: true }];
  sprint.documentSteps = sprint.documentSteps.map(r => r.documentStep === 'SPEC' ? { ...r, document: 'specs/28j-spec.md', documentMissing: false } : r);
  return snap;
}

function entry(menu, text) {
  return [...menu.querySelectorAll('button')].find(b => b.textContent === text);
}

async function openSprintMenu(v) {
  const head = v.$('[data-role="sprint-head"]');
  await act(async () => { head.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const menu = v.$('[data-role="sprint-menu"]');
  assert.ok(menu, 'the sprint menu opens');
  return menu;
}

test('T2c: the stage menu holds Open the stage in the plan, and a click sends the open message once with the plan of its phase', async () => {
  const opened = [];
  const v = await drawWith(sprintWith([false, false, false, false, false]), { onOpen: (p) => opened.push(p) });
  try {
    const row = v.$('[data-role="stage-row"]');
    await act(async () => { row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const menu = v.$('[data-role="stage-menu"]');
    assert.ok(menu, 'the stage menu opens');
    const open = entry(menu, 'Open the stage in the plan');
    assert.ok(open, 'the stage menu holds Open the stage in the plan');
    await act(async () => { open.click(); });
    assert.deepEqual(opened, ['plans/one.md'], 'one open message, with the plan of the stage phase');
  } finally { v.dispose(); }
});

test('T2c: the sprint menu holds Open the sprint document and Open the plan, and each click sends the open message once', async () => {
  const opened = [];
  const v = await drawWith(sprintWith([false, false, false, false, false]), { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openSprintMenu(v);
    const doc = entry(menu, 'Open the sprint document');
    assert.ok(doc, 'the sprint menu holds Open the sprint document');
    await act(async () => { doc.click(); });
    assert.deepEqual(opened, ['specs/28j-spec.md'], 'the document click sends one open message with the spec');
    // the document click closes the menu; the plan entry is read from a menu opened again
    const menuAgain = await openSprintMenu(v);
    const plan = entry(menuAgain, 'Open the plan');
    assert.ok(plan, 'the sprint menu holds Open the plan');
    await act(async () => { plan.click(); });
    assert.deepEqual(opened, ['specs/28j-spec.md', 'plans/one.md'], 'the plan click sends one open message with the plan');
  } finally { v.dispose(); }
});

test('T2c: with 3 of 5 stages marked the sprint menu offers both Mark the whole sprint to be done and Unmark the sprint, and Unmark sends unmark for the sprint', async () => {
  const sent = [];
  const v = await drawWith(sprintWith([true, true, true, false, false]), { onCommand: (c) => sent.push(c) });
  try {
    const menu = await openSprintMenu(v);
    assert.ok(entry(menu, 'Mark the whole sprint to be done'), 'Mark is offered while a stage is unmarked');
    const unmark = entry(menu, 'Unmark the sprint');
    assert.ok(unmark, 'Unmark is offered while a stage is marked');
    await act(async () => { unmark.click(); });
    assert.deepEqual(sent, [{ name: 'unmark', arguments: { sprint: '28j' } }], 'Unmark sends unmark for the sprint');
  } finally { v.dispose(); }
});

test('T2c: with no stage marked the sprint menu offers Mark only', async () => {
  const v = await drawWith(sprintWith([false, false, false, false, false]));
  try {
    const menu = await openSprintMenu(v);
    assert.ok(entry(menu, 'Mark the whole sprint to be done'), 'Mark is offered');
    assert.ok(entry(menu, 'Unmark the sprint') === undefined, 'Unmark is not offered');
  } finally { v.dispose(); }
});

test('T2c: with every stage marked the sprint menu offers Unmark only', async () => {
  const v = await drawWith(sprintWith([true, true, true, true, true]));
  try {
    const menu = await openSprintMenu(v);
    assert.ok(entry(menu, 'Unmark the sprint'), 'Unmark is offered');
    assert.ok(entry(menu, 'Mark the whole sprint to be done') === undefined, 'Mark is not offered');
  } finally { v.dispose(); }
});
