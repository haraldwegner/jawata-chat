// Add audit from file: the button stands on the SPEC row, the PLAN row and each stage row whose checkpoint is not empty. Each sends its own
// row's gate and checkpoint, with the round of that gate (and that checkpoint, for a stage), one more than the highest round held.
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

// A stub source: it answers snapshot() with the snapshot it holds, records every command and prompt, and answers each command with the next
// answer it is given (or rejects when told to).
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
    prompt(text) { state.prompts.push(text); },
    open() {},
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

const audit = (id, gate, checkpoint, round) => ({
  id, gate, checkpoint, round, verdict: 'SIGN_OFF', kind: 'hire', hireId: `hire-${id}`, file: null,
  baseline: '', audited: '', counts: true, signedAt: null,
});

// The open sprint 28j of marked-two, with the audits the tests count from: one RAW_SPEC round 1, one SPEC_PLAN round 2, one CHECKPOINT
// round 1 of 'checkpoint 1' and one CHECKPOINT round 5 of 'checkpoint 2'.
const base = () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  snapshot.sprints[0].audits = [
    audit('aud-28j-01', 'RAW_SPEC', '', 1),
    audit('aud-28j-02', 'SPEC_PLAN', '', 2),
    audit('aud-28j-03', 'CHECKPOINT', 'checkpoint 1', 1),
    audit('aud-28j-04', 'CHECKPOINT', 'checkpoint 2', 5),
  ];
  return snapshot;
};

// The next round of a gate (and of a checkpoint, for the CHECKPOINT gate), computed from the snapshot the test holds.
const nextRound = (snapshot, gate, checkpoint = null) => 1 + Math.max(0, ...snapshot.sprints[0].audits
  .filter(a => a.gate === gate && (checkpoint === null || a.checkpoint === checkpoint)).map(a => a.round));

const questionText = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;

test('gate SPEC: the SPEC row of the open sprint holds the button; Confirm sends RAW_SPEC with the round of the RAW_SPEC audits', async () => {
  const snapshot = base();
  const { source, state } = stubSource(snapshot);
  source.chooseFile = async () => '/x/spec-audit.md';
  const v = await mount(source);
  try {
    const buttons = v.phase('SPEC').querySelectorAll('[data-role="add-audit-from-file"]');
    assert.equal(buttons.length, 1, 'the SPEC row holds exactly one button');
    await v.click(buttons[0]);
    assert.deepEqual(state.commands, [], 'the click sends nothing');
    const round = nextRound(snapshot, 'RAW_SPEC');
    assert.equal(questionText(v), `Add spec-audit.md as the audit of 28j, round ${round}? It counts after you sign off the import.`);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'add_audit_from_file', arguments: { sprint: '28j', gate: 'RAW_SPEC', checkpoint: '', file: '/x/spec-audit.md', round } }]);
  } finally { v.unmount(); }
});

test('gate PLAN: the PLAN row holds the button; Confirm sends SPEC_PLAN with the round of the SPEC_PLAN audits', async () => {
  const snapshot = base();
  const { source, state } = stubSource(snapshot);
  source.chooseFile = async () => '/x/plan-audit.md';
  const v = await mount(source);
  try {
    const buttons = v.phase('PLAN').querySelectorAll('[data-role="add-audit-from-file"]');
    assert.equal(buttons.length, 1, 'the PLAN row holds exactly one button');
    await v.click(buttons[0]);
    assert.deepEqual(state.commands, [], 'the click sends nothing');
    const round = nextRound(snapshot, 'SPEC_PLAN');
    assert.equal(round, 3, 'the snapshot holds one SPEC_PLAN audit of round 2');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'add_audit_from_file', arguments: { sprint: '28j', gate: 'SPEC_PLAN', checkpoint: '', file: '/x/plan-audit.md', round } }]);
  } finally { v.unmount(); }
});

test('gate CHECKPOINT: the stage row with checkpoint 1 holds the button; Confirm sends CHECKPOINT with that checkpoint and its round', async () => {
  const snapshot = base();
  const { source, state } = stubSource(snapshot);
  source.chooseFile = async () => '/x/checkpoint-1-audit.md';
  const v = await mount(source);
  try {
    const buttons = v.row('3').querySelectorAll('[data-role="add-audit-from-file"]');
    assert.equal(buttons.length, 1, 'the stage row with checkpoint 1 holds exactly one button');
    await v.click(buttons[0]);
    assert.deepEqual(state.commands, [], 'the click sends nothing');
    const round = nextRound(snapshot, 'CHECKPOINT', 'checkpoint 1');
    assert.equal(round, 2, 'checkpoint 1 holds one CHECKPOINT audit of round 1');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'add_audit_from_file', arguments: { sprint: '28j', gate: 'CHECKPOINT', checkpoint: 'checkpoint 1', file: '/x/checkpoint-1-audit.md', round } }]);
  } finally { v.unmount(); }
});

test('two checkpoints, two buttons: the stage with checkpoint 2 sends checkpoint 2 and round 6, never the other one', async () => {
  const snapshot = base();
  const { source, state } = stubSource(snapshot);
  source.chooseFile = async () => '/x/checkpoint-2-audit.md';
  const v = await mount(source);
  try {
    await v.click(v.row('5').querySelector('[data-role="add-audit-from-file"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'add_audit_from_file', arguments: { sprint: '28j', gate: 'CHECKPOINT', checkpoint: 'checkpoint 2', file: '/x/checkpoint-2-audit.md', round: 6 } }]);
    assert.equal(nextRound(snapshot, 'CHECKPOINT', 'checkpoint 2'), 6);
    await v.click(v.row('3').querySelector('[data-role="add-audit-from-file"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands[1], { name: 'add_audit_from_file', arguments: { sprint: '28j', gate: 'CHECKPOINT', checkpoint: 'checkpoint 1', file: '/x/checkpoint-2-audit.md', round: 2 } });
  } finally { v.unmount(); }
});

test('no button on the AUDIT row, on a closed sprint, without a chooser, or on a stage with an empty checkpoint', async () => {
  // the AUDIT row of the open sprint
  {
    const { source } = stubSource(base());
    source.chooseFile = async () => '/x/a.md';
    const v = await mount(source);
    try {
      assert.equal(v.phase('AUDIT').querySelectorAll('[data-role="add-audit-from-file"]').length, 0, 'the AUDIT row holds no button');
      assert.equal(v.row('1').querySelectorAll('[data-role="add-audit-from-file"]').length, 0, 'stage 1 has an empty checkpoint: no button');
      assert.equal(v.row('2').querySelectorAll('[data-role="add-audit-from-file"]').length, 0, 'stage 2 has an empty checkpoint: no button');
      assert.equal(v.row('4').querySelectorAll('[data-role="add-audit-from-file"]').length, 0, 'stage 4 has an empty checkpoint: no button');
    } finally { v.unmount(); }
  }
  // a closed sprint holds none anywhere
  {
    const snapshot = base();
    snapshot.sprints[0].standing = 'closed';
    const { source } = stubSource(snapshot);
    source.chooseFile = async () => '/x/a.md';
    const v = await mount(source);
    try {
      assert.equal(v.$$('[data-role="add-audit-from-file"]').length, 0, 'the closed sprint holds no button');
    } finally { v.unmount(); }
  }
  // a page whose source has no chooser holds none
  {
    const { source } = stubSource(base());
    const v = await mount(source);
    try {
      assert.equal(v.$$('[data-role="add-audit-from-file"]').length, 0, 'no chooser, no button');
    } finally { v.unmount(); }
  }
});
