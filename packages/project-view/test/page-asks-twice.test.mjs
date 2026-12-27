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
  for (const p of sprint.documentSteps) { p.lock = null; }
  sprint.documentSteps.find(p => p.documentStep === 'SPEC').document = 'docs/SPEC.md';
  // the SPEC document waits for its sign-off and the plan waits for its approval: only then are they drawn on their rows (P14, P10)
  snap.waitingForYou = [
    { kind: 'signOff', sprint: '28j', documentStep: 'SPEC' },
    { kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN' },
  ];
  return snap;
}

test('Sign off in the SPEC row menu asks Sign off the spec of 28j?, and Confirm sends sign_off for SPEC once', async () => {
  const { source, state } = stubSource(unlockedSnapshot());
  const v = await mount(source);
  try {
    const more = () => v.phase('SPEC').querySelector('[data-role="document-more"]');
    const entry = () => v.phase('SPEC').querySelector('[data-role="doc-sign-off-entry"]');
    await v.click(more());
    await v.click(entry());
    assert.deepEqual(state.commands, [], 'one click sends nothing');
    assert.equal(questionOf(v), 'Sign off the spec of 28j?');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    assert.equal(questionOf(v), null, 'Cancel ends the question');
    await v.click(more());
    await v.click(entry());
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'sign_off', arguments: { sprint: '28j', documentStep: 'SPEC' } }], 'Confirm sends the command once');
    assert.equal(questionOf(v), null, 'Confirm ends the question');
  } finally { v.unmount(); }
});

test('Approve plan in the PLAN row menu asks Approve the plan of 28j?, and Confirm sends approve_plan once; the sprint head draws none (P10)', async () => {
  const { source, state } = stubSource(unlockedSnapshot());
  const v = await mount(source);
  try {
    assert.ok(v.$('[data-role="approve-plan"]') === null, 'the sprint head draws no Approve plan');
    const plan = () => v.$('[data-role="phase"][data-phase="PLAN"]');
    await v.click(plan().querySelector('[data-role="document-more"]'));
    await v.click(plan().querySelector('[data-role="doc-approve-plan-entry"]'));
    assert.deepEqual(state.commands, [], 'one click sends nothing');
    assert.equal(questionOf(v), 'Approve the plan of 28j?');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    assert.equal(questionOf(v), null, 'Cancel ends the question');
    await v.click(plan().querySelector('[data-role="document-more"]'));
    await v.click(plan().querySelector('[data-role="doc-approve-plan-entry"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'approve_plan', arguments: { sprint: '28j' } }], 'Confirm sends approve_plan once');
    assert.equal(questionOf(v), null, 'Confirm ends the question');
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

test('a locked Sign off sends nothing and opens no question; no Approve plan is drawn in the sprint head', async () => {
  // marked-two as the engine wrote it: its SPEC and PLAN phases carry a lock. The SPEC phase holds no document in the fixture, so the
  // document is set here so that Sign off is drawn, and the SPEC sign-off waits; the lock is what this test pins.
  const snap = structuredClone(fixture('marked-two.json'));
  snap.sprints[0].standing = 'open';
  snap.sprints[0].documentSteps.find(p => p.documentStep === 'SPEC').document = 'docs/SPEC.md';
  snap.waitingForYou = [{ kind: 'signOff', sprint: '28j', documentStep: 'SPEC' }];
  const { source, state } = stubSource(snap);
  const v = await mount(source);
  try {
    await v.click(v.phase('SPEC').querySelector('[data-role="document-more"]'));
    const signOff = v.phase('SPEC').querySelector('[data-role="doc-sign-off-entry"]');
    assert.equal(signOff.disabled, true, 'a locked Sign off entry is disabled');
    await v.click(signOff);
    assert.equal(questionOf(v), null, 'a locked Sign off opens no question');

    assert.ok(v.$('[data-role="approve-plan"]') === null, 'the sprint head draws no Approve plan, locked or not');

    assert.deepEqual(state.commands, [], 'nothing is sent');
  } finally { v.unmount(); }
});
