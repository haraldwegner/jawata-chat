// R1.2-3 round 3, A2: the sprint menu's "Open the plan" opens the sprint's own plan (its PLAN document),
// else the first phase's plan; the stage menu's "Open the stage in the plan" opens the stage's phase plan,
// else the sprint's own plan, else no entry. The sprint menu's "Open the sprint document" opens the spec.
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

// one sprint with one stage in phase stagePhase; the sprint's PLAN document is own ('' = none), its SPEC is specs/28j-spec.md
function snapFor({ own, phases, stagePhase }) {
  const snap = fixture('marked-two.json');
  const sprint = snap.sprints[0];
  const base = structuredClone(sprint.stages[0]);
  sprint.stages = [{ ...base, id: '1', order: 1, title: 'Stage 1', mark: false, phase: stagePhase }];
  sprint.phases = phases;
  sprint.documentSteps = sprint.documentSteps.map(r => {
    if (r.documentStep === 'SPEC') return { ...r, document: 'specs/28j-spec.md', documentMissing: false };
    if (r.documentStep === 'PLAN') return { ...r, document: own, documentMissing: own === '' };
    return r;
  });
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

async function openStageMenu(v) {
  const row = v.$('[data-role="stage-row"]');
  await act(async () => { row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  const menu = v.$('[data-role="stage-menu"]');
  assert.ok(menu, 'the stage menu opens');
  return menu;
}

test('plan paths: the sprint menu opens the sprint own plan when its PLAN document names one', async () => {
  const opened = [];
  const snap = snapFor({ own: 'plans/own.md', phases: [{ name: 'one', plan: 'plans/one.md', approved: true }], stagePhase: 'one' });
  const v = await drawWith(snap, { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openSprintMenu(v);
    const plan = entry(menu, 'Open the plan');
    assert.ok(plan, 'the sprint menu holds Open the plan');
    await act(async () => { plan.click(); });
    assert.deepEqual(opened, ['plans/own.md'], 'Open the plan sends one open message with the sprint own plan');
  } finally { v.dispose(); }
});

test('plan paths: the sprint menu opens the first phase plan when the sprint own PLAN document is empty', async () => {
  const opened = [];
  const snap = snapFor({ own: '', phases: [{ name: 'one', plan: 'plans/one.md', approved: true }], stagePhase: 'one' });
  const v = await drawWith(snap, { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openSprintMenu(v);
    const plan = entry(menu, 'Open the plan');
    assert.ok(plan, 'the sprint menu holds Open the plan');
    await act(async () => { plan.click(); });
    assert.deepEqual(opened, ['plans/one.md'], 'Open the plan sends one open message with the first phase plan');
  } finally { v.dispose(); }
});

test('plan paths: the sprint menu holds no Open the plan entry when neither the sprint nor any phase names a plan', async () => {
  const snap = snapFor({ own: '', phases: [{ name: 'one', plan: '', approved: false }], stagePhase: 'one' });
  const v = await drawWith(snap);
  try {
    const menu = await openSprintMenu(v);
    assert.equal(entry(menu, 'Open the plan'), undefined, 'the sprint menu holds no Open the plan entry');
  } finally { v.dispose(); }
});

test('plan paths: the stage menu opens the stage phase plan before the sprint own plan', async () => {
  const opened = [];
  const snap = snapFor({ own: 'plans/own.md', phases: [{ name: 'one', plan: 'plans/one.md', approved: true }], stagePhase: 'one' });
  const v = await drawWith(snap, { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openStageMenu(v);
    const open = entry(menu, 'Open the stage in the plan');
    assert.ok(open, 'the stage menu holds Open the stage in the plan');
    await act(async () => { open.click(); });
    assert.deepEqual(opened, ['plans/one.md'], 'one open message, with the plan of the stage phase');
  } finally { v.dispose(); }
});

test('plan paths: a stage in no phase opens the sprint own plan', async () => {
  const opened = [];
  const snap = snapFor({ own: 'plans/own.md', phases: [{ name: 'one', plan: 'plans/one.md', approved: true }], stagePhase: '' });
  const v = await drawWith(snap, { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openStageMenu(v);
    const open = entry(menu, 'Open the stage in the plan');
    assert.ok(open, 'the stage menu holds Open the stage in the plan');
    await act(async () => { open.click(); });
    assert.deepEqual(opened, ['plans/own.md'], 'one open message, with the sprint own plan');
  } finally { v.dispose(); }
});

test('plan paths: a stage in no phase of a sprint with no plan holds no Open the stage in the plan entry', async () => {
  const snap = snapFor({ own: '', phases: [{ name: 'one', plan: 'plans/one.md', approved: true }], stagePhase: '' });
  const v = await drawWith(snap);
  try {
    const menu = await openStageMenu(v);
    assert.equal(entry(menu, 'Open the stage in the plan'), undefined, 'the stage menu holds no Open the stage in the plan entry');
  } finally { v.dispose(); }
});

test('plan paths: Open the sprint document still opens the spec', async () => {
  const opened = [];
  const snap = snapFor({ own: 'plans/own.md', phases: [{ name: 'one', plan: 'plans/one.md', approved: true }], stagePhase: 'one' });
  const v = await drawWith(snap, { onOpen: (p) => opened.push(p) });
  try {
    const menu = await openSprintMenu(v);
    const doc = entry(menu, 'Open the sprint document');
    assert.ok(doc, 'the sprint menu holds Open the sprint document');
    await act(async () => { doc.click(); });
    assert.deepEqual(opened, ['specs/28j-spec.md'], 'the document click sends one open message with the spec');
  } finally { v.dispose(); }
});
