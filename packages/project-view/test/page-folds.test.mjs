// The page's sprint shapes and folds: a sprint with phases draws one element per phase with its stages under it, a sprint with one
// plan draws its stages directly, a sprint with deliverables only draws them with no run and no box; a fold button hides what it
// folds; a box on a phase and on the sprint sends one command for that phase or sprint and changes nothing it draws.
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

// A stub source: it answers snapshot() with the snapshot it holds and records every command and prompt.
function stubSource(snapshot, answers = []) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set(), answers: [...answers] };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      const next = state.answers.length > 0 ? state.answers.shift() : { ok: true };
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    },
    open() {},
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
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// The marked-two fixture's sprint 28j with two his phases, `one` holding stages 1 and 2 and `two` holding stages 3, 4 and 5;
// marks maps a stage id to its mark.
function snapshotWithPhases(marks = {}) {
  const snap = fixture('marked-two.json');
  const sprint = snap.sprints[0];
  sprint.phases = [{ name: 'one', plan: 'plans/one.md', approved: true }, { name: 'two', plan: 'plans/two.md', approved: false }];
  for (const stage of sprint.stages) {
    stage.phase = ['1', '2'].includes(stage.id) ? 'one' : 'two';
    if (stage.id in marks) { stage.mark = marks[stage.id]; }
  }
  return snap;
}

const phaseEl = (m, name) => m.$(`[data-role="his-phase"][data-his-phase="${name}"]`);

test('a sprint with two phases draws one element per phase, each holding its own stages', async () => {
  const m = await mount(stubSource(snapshotWithPhases()).source);
  try {
    assert.equal(m.$$('[data-role="his-phase"]').length, 2);
    assert.equal(phaseEl(m, 'one').querySelectorAll('[data-role="stage-row"]').length, 2);
    assert.equal(phaseEl(m, 'two').querySelectorAll('[data-role="stage-row"]').length, 3);
  } finally { m.unmount(); }
});

test('a sprint with one plan and no phases draws its stages directly under the sprint, with no phase element', async () => {
  const m = await mount(stubSource(fixture('marked-two.json')).source);
  try {
    assert.equal(m.$$('[data-role="his-phase"]').length, 0);
    assert.equal(m.$$('[data-role="stage-row"]').length, 5);
  } finally { m.unmount(); }
});

test('a sprint with deliverables and no stages draws the deliverables, no stage row, no box and no run button', async () => {
  const snap = fixture('marked-two.json');
  const sprint = snap.sprints[0];
  sprint.stages = [];
  sprint.phases = [];
  sprint.deliverables = ['first', 'second'];
  const m = await mount(stubSource(snap).source);
  try {
    assert.deepEqual(m.$$('[data-role="deliverables"] li').map(li => li.textContent), ['first', 'second']);
    assert.equal(m.$$('[data-sprint="28j"] [data-role="stage-row"]').length, 0);
    assert.equal(m.$$('[data-sprint="28j"] [data-role="run-marked"]').length, 0);
    assert.equal(m.$$('[data-sprint="28j"] [data-role="row-run-marked"]').length, 0);
  } finally { m.unmount(); }
});

test('the fold button of a phase hides that phase\'s stages, and a second click shows them again', async () => {
  const m = await mount(stubSource(snapshotWithPhases()).source);
  try {
    await m.click(phaseEl(m, 'one').querySelector('[data-role="fold-phase"]'));
    assert.equal(phaseEl(m, 'one').querySelectorAll('[data-role="stage-row"]').length, 0);
    assert.equal(phaseEl(m, 'two').querySelectorAll('[data-role="stage-row"]').length, 3);
    await m.click(phaseEl(m, 'one').querySelector('[data-role="fold-phase"]'));
    assert.equal(phaseEl(m, 'one').querySelectorAll('[data-role="stage-row"]').length, 2);
  } finally { m.unmount(); }
});

test('the fold button of the sprint hides all its stage rows and phases, and a second click shows them again', async () => {
  const m = await mount(stubSource(snapshotWithPhases()).source);
  try {
    await m.click(m.$('[data-role="fold-sprint"]'));
    assert.equal(m.$$('[data-role="stage-row"]').length, 0);
    await m.click(m.$('[data-role="fold-sprint"]'));
    assert.equal(m.$$('[data-role="stage-row"]').length, 5);
  } finally { m.unmount(); }
});

test('a new snapshot pushed to the page keeps a folded sprint folded', async () => {
  const { source, state, notify } = stubSource(snapshotWithPhases());
  const m = await mount(source);
  try {
    await m.click(m.$('[data-role="fold-sprint"]'));
    state.snapshot = snapshotWithPhases({ '1': true });
    notify();
    await flush();
    assert.equal(m.$$('[data-role="stage-row"]').length, 0);
  } finally { m.unmount(); }
});

test('a click on the box of a phase with no stage marked sends one mark command with the sprint and the phase', async () => {
  const { source, state } = stubSource(snapshotWithPhases({ '1': false, '2': false, '3': false, '4': false, '5': false }));
  const m = await mount(source);
  try {
    await m.click(phaseEl(m, 'one').querySelector('[data-role="mark-phase"]'));
    assert.deepEqual(state.commands, [{ name: 'mark', arguments: { sprint: '28j', phase: 'one' } }]);
  } finally { m.unmount(); }
});

test('a click on the box of the sprint with no stage marked sends one mark command with the sprint', async () => {
  const { source, state } = stubSource(snapshotWithPhases({ '1': false, '2': false, '3': false, '4': false, '5': false }));
  const m = await mount(source);
  try {
    await m.click(m.$('[data-role="mark-sprint"]'));
    assert.deepEqual(state.commands, [{ name: 'mark', arguments: { sprint: '28j' } }]);
  } finally { m.unmount(); }
});

test('with every stage of phase one marked, its box is checked, the sprint box is indeterminate, and a click sends unmark for the phase', async () => {
  const { source, state } = stubSource(snapshotWithPhases({ '1': true, '2': true, '3': false, '4': false, '5': false }));
  const m = await mount(source);
  try {
    const one = phaseEl(m, 'one').querySelector('[data-role="mark-phase"]');
    const all = m.$('[data-role="mark-sprint"]');
    assert.equal(one.checked, true);
    assert.equal(all.checked, false);
    assert.equal(all.indeterminate, true);
    await m.click(one);
    assert.deepEqual(state.commands, [{ name: 'unmark', arguments: { sprint: '28j', phase: 'one' } }]);
  } finally { m.unmount(); }
});

test('with every stage marked, the sprint box is checked and a click sends unmark for the sprint', async () => {
  const { source, state } = stubSource(snapshotWithPhases({ '1': true, '2': true, '3': true, '4': true, '5': true }));
  const m = await mount(source);
  try {
    const all = m.$('[data-role="mark-sprint"]');
    assert.equal(all.checked, true);
    await m.click(all);
    assert.deepEqual(state.commands, [{ name: 'unmark', arguments: { sprint: '28j' } }]);
  } finally { m.unmount(); }
});

test('the stage box still sends mark with the sprint and the stage', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const m = await mount(source);
  try {
    const row = m.$('[data-role="stage-row"][data-stage-id="2"]');
    await m.click(row.querySelector('[data-role="stage-more"]'));
    await m.click(row.querySelector('[data-role="mark-entry"]'));
    assert.deepEqual(state.commands, [{ name: 'mark', arguments: { sprint: '28j', stage: '2' } }]);
  } finally { m.unmount(); }
});
