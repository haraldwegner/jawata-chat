// The four commands that ask first (R1.1 D15): Sign off, Approve plan, Close plan and Run marked stages draw a question with Confirm and
// Cancel, and send their command only on Confirm, once. A locked Sign off or Approve plan sends nothing and opens no question.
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

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], prompts: [], opened: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
    prompt(text) { state.prompts.push(text); },
    open(path) { state.opened.push(path); },
  };
  return { source, state };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    phase: (name) => container.querySelector(`[data-role="phase"][data-phase="${name}"]`),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const questionOf = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;

/**
 * The ask-twice contract for one command: one click opens the question and sends nothing; Cancel sends nothing and ends the question;
 * a second click and Confirm send the command exactly once and end the question.
 */
async function assertAsksTwice(v, state, openButton, text, command) {
  await v.click(openButton());
  assert.deepEqual(state.commands, [], 'one click sends nothing');
  assert.equal(questionOf(v), text);

  await v.click(v.$('[data-role="cancel-question"]'));
  assert.deepEqual(state.commands, [], 'Cancel sends nothing');
  assert.equal(questionOf(v), null, 'Cancel ends the question');

  await v.click(openButton());
  await v.click(v.$('[data-role="confirm-question"]'));
  assert.deepEqual(state.commands, [command], 'Confirm sends the command once');
  assert.equal(questionOf(v), null, 'Confirm ends the question');
}

/** The marked-two fixture of the open sprint 28j with every phase unlocked, and its SPEC phase holding a document. */
function unlockedSnapshot() {
  const snap = structuredClone(fixture('marked-two.json'));
  const sprint = snap.sprints[0];
  sprint.standing = 'open';
  for (const p of sprint.phases) { p.lock = null; }
  sprint.phases.find(p => p.phase === 'SPEC').document = 'docs/SPEC.md';
  return snap;
}

test('Sign off on the SPEC row asks Sign off SPEC of 28j?, and Confirm sends sign_off for SPEC once', async () => {
  const { source, state } = stubSource(unlockedSnapshot());
  const v = await mount(source);
  try {
    await assertAsksTwice(v,
      state,
      () => v.phase('SPEC').querySelector('[data-role="sign-off"]'),
      'Sign off SPEC of 28j?',
      { name: 'sign_off', arguments: { sprint: '28j', phase: 'SPEC' } });
  } finally { v.unmount(); }
});

test('Approve plan asks Approve the plan of 28j?, and Confirm sends approve_plan once', async () => {
  const { source, state } = stubSource(unlockedSnapshot());
  const v = await mount(source);
  try {
    await assertAsksTwice(v,
      state,
      () => v.$('[data-role="approve-plan"]'),
      'Approve the plan of 28j?',
      { name: 'approve_plan', arguments: { sprint: '28j' } });
  } finally { v.unmount(); }
});

test('Close plan on a plan under a stage asks Close plan <its name>?, and Confirm sends close_plan with the plan id once', async () => {
  const snap = unlockedSnapshot();
  snap.sprints[0].stages[0].plans = [{ id: 'plan-close-1', name: 'a plan to close', entered: 1, passed: 1 }];
  const planName = snap.sprints[0].stages[0].plans[0].name;
  const { source, state } = stubSource(snap);
  const v = await mount(source);
  try {
    await assertAsksTwice(v,
      state,
      () => v.row('1').querySelector('[data-role="close-plan"]'),
      `Close plan ${planName}?`,
      { name: 'close_plan', arguments: { plan: 'plan-close-1' } });
  } finally { v.unmount(); }
});

test('Run the marked stages from the top button asks Run the marked stages (3)?, and Confirm sends run once', async () => {
  const { source, state } = stubSource(fixture('marked-three.json'));
  const v = await mount(source);
  try {
    await assertAsksTwice(v,
      state,
      () => v.$('[data-role="run-marked"]'),
      'Run the marked stages (3)?',
      { name: 'run' });
  } finally { v.unmount(); }
});

test('Run the marked stages from a marked row asks Run the marked stages (3)?, and Confirm sends run once', async () => {
  const snap = fixture('marked-three.json');
  const markedId = snap.sprints[0].stages.find(s => s.mark).id;
  const { source, state } = stubSource(snap);
  const v = await mount(source);
  try {
    await assertAsksTwice(v,
      state,
      () => v.row(markedId).querySelector('[data-role="row-run-marked"]'),
      'Run the marked stages (3)?',
      { name: 'run' });
  } finally { v.unmount(); }
});

test('a locked Sign off or Approve plan sends nothing and opens no question', async () => {
  // marked-two as the engine wrote it: its SPEC and PLAN phases carry a lock. The SPEC phase holds no document in the fixture, so the
  // document is set here so that Sign off is drawn; the lock is what this test pins.
  const snap = structuredClone(fixture('marked-two.json'));
  snap.sprints[0].standing = 'open';
  snap.sprints[0].phases.find(p => p.phase === 'SPEC').document = 'docs/SPEC.md';
  const { source, state } = stubSource(snap);
  const v = await mount(source);
  try {
    const signOff = v.phase('SPEC').querySelector('[data-role="sign-off"]');
    assert.equal(signOff.disabled, true, 'a locked Sign off is disabled');
    await v.click(signOff);
    assert.equal(questionOf(v), null, 'a locked Sign off opens no question');

    const approve = v.$('[data-role="approve-plan"]');
    assert.equal(approve.disabled, true, 'a locked Approve plan is disabled');
    await v.click(approve);
    assert.equal(questionOf(v), null, 'a locked Approve plan opens no question');

    assert.deepEqual(state.commands, [], 'nothing is sent');
  } finally { v.unmount(); }
});
