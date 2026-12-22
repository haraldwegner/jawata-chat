// The project page's commands on sprints, phases, plans and stages: Approve plan, Sign off and Open on a phase with a document, Close plan on a
// plan, and Remove stage, which asks before it sends. The page sends the engine's commands through its source and opens documents through open.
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

const { ProjectPage } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds, records every command, prompt and open, and answers each command ok.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], prompts: [], opened: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
    open(path) { state.opened.push(path); },
  };
  const notify = () => { for (const listener of [...state.listeners]) { listener(); } };
  return { source, state, notify };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  const within = (el, label) => [...el.querySelectorAll('button')].filter(b => b.textContent === label);
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    buttons: (label) => [...container.querySelectorAll('button')].filter(b => b.textContent === label),
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    phase: (name) => container.querySelector(`[data-role="phase"][data-phase="${name}"]`),
    within,
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('Approve plan of a sprint sends approve_plan with that sprint, from the Waiting-for-you row (the sprint head has none)', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0].name;
  for (const p of snapshot.sprints[0].documentSteps) { delete p.lock; } // the engine locks Approve plan in this fixture; the lock is pinned in audit-rows.test.mjs
  snapshot.waitingForYou = [{ kind: 'approvePlan', sprint, documentStep: 'PLAN' }];
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    const button = v.buttons('Approve plan');
    assert.equal(button.length, 1, 'the page has one Approve plan button, the waiting row\'s');
    assert.ok(button[0].closest('[data-role="waiting-row"]') !== null, 'it is in the Waiting-for-you row');
    await v.click(button[0]);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'approve_plan', arguments: { sprint } }]);
  } finally { v.unmount(); }
});

test('a phase with a document shows Sign off and Open, a phase with none shows neither; Sign off sends sign_off with that phase, Open opens the path and sends nothing', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0].name;
  const phases = snapshot.sprints[0].documentSteps;
  assert.equal(phases.length, 6, 'the fixture has six phases');
  phases.forEach(p => { p.document = ''; delete p.lock; }); // the engine locks Sign off in this fixture; the lock is pinned in audit-rows.test.mjs
  phases.find(p => p.documentStep === 'SPEC').document = 'docs/SPEC.md';
  snapshot.waitingForYou = [{ kind: 'signOff', sprint, documentStep: 'SPEC' }]; // Sign off is drawn on the document that waits for it
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    const spec = v.phase('SPEC');
    const brainstorm = v.phase('BRAINSTORM');
    assert.equal(v.within(spec, 'Sign off').length, 1, 'the phase with a document has Sign off');
    assert.equal(v.within(spec, 'Open').length, 1, 'the phase with a document has Open');
    assert.equal(v.within(brainstorm, 'Sign off').length, 0, 'a phase with no document has no Sign off');
    assert.equal(v.within(brainstorm, 'Open').length, 0, 'a phase with no document has no Open');
    assert.equal(v.$$('[data-role="phase"]').filter(li => li.textContent.includes('Sign off')).length, 1, 'one phase in all has Sign off');
    await v.click(v.within(spec, 'Sign off')[0]);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'sign_off', arguments: { sprint, documentStep: 'SPEC' } }]);
    await v.click(v.within(spec, 'Open')[0]);
    assert.deepEqual(state.opened, ['docs/SPEC.md'], 'Open calls open with the path');
    assert.equal(state.commands.length, 1, 'Open sends no command');
  } finally { v.unmount(); }
});

test('Close plan on a plan under a stage sends close_plan with the plan id', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  snapshot.sprints[0].stages[0].plans = [{ id: 'plan-close-1', name: 'a plan to close', entered: 1, passed: 1 }];
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    const buttons = v.row('1').querySelectorAll('[data-role="close-plan"]');
    assert.equal(buttons.length, 1, 'the one plan under stage 1 has one Close plan button');
    await v.click(buttons[0]);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'close_plan', arguments: { plan: 'plan-close-1' } }]);
  } finally { v.unmount(); }
});

test('Remove stage first sends nothing and shows Confirm remove stage; Cancel sends nothing and restores it; the confirm sends remove_stage once', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0].name;
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    const row = () => v.row('1');
    await v.click(row().querySelector('[data-role="remove-stage"]'));
    assert.equal(state.commands.length, 0, 'the first click sends nothing');
    assert.equal(v.within(row(), 'Confirm remove stage').length, 1, 'the first click shows Confirm remove stage');
    await v.click(row().querySelector('[data-role="cancel-remove-stage"]'));
    assert.equal(state.commands.length, 0, 'Cancel sends nothing');
    assert.equal(row().querySelector('[data-role="remove-stage"]') !== null, true, 'Cancel restores Remove stage');
    await v.click(row().querySelector('[data-role="remove-stage"]'));
    await v.click(row().querySelector('[data-role="confirm-remove-stage"]'));
    assert.deepEqual(state.commands, [{ name: 'remove_stage', arguments: { sprint, stage: '1' } }]);
  } finally { v.unmount(); }
});
