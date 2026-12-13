// The audit rows of design D19 and the Override… of D18 on the project page: each phase and checkpoint row shows its audit, the warning
// colour marks the states that are not audited, an overridable row offers Override… (a question, asked twice), and a locked step is greyed.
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
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    button: (label) => [...container.querySelectorAll('button')].find(b => b.textContent === label),
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    phase: (name) => container.querySelector(`[data-role="phase"][data-phase="${name}"]`),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const questionOf = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;

/** A valid AuditState; `over` replaces keys. */
const audit = (over = {}) => ({
  state: 'signed',
  text: 'audited, SIGN-OFF, round 2',
  against: 'spec.md at 3fa9c1d20b7e',
  file: null,
  hireId: 'h1',
  round: 2,
  overridable: false,
  ...over,
});

const phase = (name, over = {}) => ({ phase: name, state: 'DONE', document: `${name.toLowerCase()}.md`, ...over });
const DEFAULT_PHASES = [phase('SPEC'), phase('PLAN')];

/** A copy of a snapshot as the engine wrote it before the audit rows: no `audit` on a phase or a stage, and no `lock` on a phase. */
function withoutAudits(snapshot) {
  const copy = structuredClone(snapshot);
  for (const sprint of copy.sprints) {
    for (const p of sprint.phases) { delete p.audit; delete p.lock; }
    for (const st of sprint.stages) { delete st.audit; }
  }
  return copy;
}

/** The marked-two fixture without the audits the engine now writes into it, with the first sprint's phases, stages or standing replaced when given. */
function snap({ phases, stages, standing } = {}) {
  const s = withoutAudits(fixture('marked-two.json'));
  const sprint = s.sprints[0];
  sprint.phases = phases ?? DEFAULT_PHASES;
  if (stages) { sprint.stages = stages; }
  if (standing !== undefined) { sprint.standing = standing; }
  return s;
}

const stagesOf = (s) => s.sprints[0].stages;

test('a SPEC phase row with a signed audit draws its text and its against, with data-audit-state signed and no warning', async () => {
  const { source } = stubSource(snap({ phases: [phase('SPEC', { audit: audit() }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    const row = v.phase('SPEC');
    const a = row.querySelector('[data-role="phase-audit"]');
    assert.ok(a, 'the row draws its audit');
    assert.equal(a.getAttribute('data-audit-state'), 'signed');
    assert.equal(a.textContent, 'audited, SIGN-OFF, round 2');
    assert.equal(a.hasAttribute('data-warning'), false, 'no warning attribute');
    assert.equal((a.getAttribute('style') ?? '').includes('--jc-warn'), false, 'no warning colour');
    assert.equal(row.querySelector('[data-role="phase-audit-against"]').textContent, 'spec.md at 3fa9c1d20b7e');
  } finally { v.unmount(); }
});

test('the seven state words: missing, refused, otherVersion and importedUnsigned are in the warning colour; signed, imported and overridden are not', async () => {
  const warn = ['missing', 'refused', 'otherVersion', 'importedUnsigned'];
  const plain = ['signed', 'imported', 'overridden'];
  for (const word of [...warn, ...plain]) {
    const { source } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: word }) }), phase('PLAN')] }));
    const v = await mount(source);
    try {
      const a = v.phase('SPEC').querySelector('[data-role="phase-audit"]');
      assert.equal(a.getAttribute('data-audit-state'), word);
      if (warn.includes(word)) {
        assert.equal(a.getAttribute('data-warning'), 'true', `${word} carries data-warning`);
        assert.ok((a.getAttribute('style') ?? '').includes('color: var(--jc-warn, #b58900)'), `${word} carries the warning colour`);
      } else {
        assert.equal(a.hasAttribute('data-warning'), false, `${word} carries no data-warning`);
        assert.equal((a.getAttribute('style') ?? '').includes('--jc-warn'), false, `${word} carries no warning colour`);
      }
    } finally { v.unmount(); }
  }
});

test('an audit with a file draws the audit-file button with the last segment, and a click opens the full path; file null draws none', async () => {
  const full = '/home/me/plans/28j/R1-audit.md';
  const { source, state } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'imported', file: full }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    const button = v.phase('SPEC').querySelector('[data-role="audit-file"]');
    assert.ok(button, 'the file button is drawn');
    assert.equal(button.textContent, 'R1-audit.md');
    await v.click(button);
    assert.deepEqual(state.opened, [full]);
  } finally { v.unmount(); }
  const none = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ file: null }) }), phase('PLAN')] }));
  const w = await mount(none.source);
  try {
    assert.equal(w.phase('SPEC').querySelector('[data-role="audit-file"]'), null);
  } finally { w.unmount(); }
});

test('a stage row with an audit draws it with the stage-audit roles and the warning rule', async () => {
  const stages = stagesOf(snap());
  stages[2] = { ...stages[2], audit: audit({ state: 'missing', text: 'not audited', against: 'plan.md at 0123456789ab', hireId: null, round: null }) };
  const { source } = stubSource(snap({ stages }));
  const v = await mount(source);
  try {
    const row = v.row('3');
    const a = row.querySelector('[data-role="stage-audit"]');
    assert.ok(a, 'the stage row draws its audit');
    assert.equal(a.getAttribute('data-audit-state'), 'missing');
    assert.equal(a.textContent, 'not audited');
    assert.equal(a.getAttribute('data-warning'), 'true');
    assert.equal(row.querySelector('[data-role="stage-audit-against"]').textContent, 'plan.md at 0123456789ab');
  } finally { v.unmount(); }
});

test('an audit not overridable, and a missing or null audit, draw no Override…; an overridable audit on SPEC draws it', async () => {
  const notOverridable = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'missing', overridable: false }) }), phase('PLAN')] }));
  const v1 = await mount(notOverridable.source);
  try {
    assert.equal(v1.button('Override…') === undefined, true, 'a missing non-overridable audit draws no Override…');
  } finally { v1.unmount(); }
  const nullAudit = stubSource(snap({ phases: [phase('SPEC', { audit: null }), phase('PLAN')] }));
  const v2 = await mount(nullAudit.source);
  try {
    assert.equal(v2.button('Override…') === undefined, true, 'a null audit draws no Override…');
  } finally { v2.unmount(); }
  const overridable = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')] }));
  const v3 = await mount(overridable.source);
  try {
    assert.ok(v3.phase('SPEC').querySelector('[data-role="override"]'), 'the SPEC row draws Override…');
  } finally { v3.unmount(); }
});

test('an overridable audit on a phase that is neither SPEC nor PLAN draws no Override…', async () => {
  const { source } = stubSource(snap({ phases: [phase('AUDIT', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    assert.equal(v.phase('AUDIT').querySelector('[data-role="override"]') === null, true, 'an AUDIT row draws no Override…');
  } finally { v.unmount(); }
});

test('Override… on a SPEC row: no command, the question with its exact text; Cancel sends nothing; Confirm sends the spec override once', async () => {
  const { source, state } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    await v.click(v.phase('SPEC').querySelector('[data-role="override"]'));
    assert.deepEqual(state.commands, [], 'the click sends no command');
    assert.equal(questionOf(v), 'Override the spec audit of 28j? It will let the spec sign-off through.');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    assert.equal(questionOf(v), null);
    await v.click(v.phase('SPEC').querySelector('[data-role="override"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'override', arguments: { sprint: '28j', step: 'spec' } }]);
  } finally { v.unmount(); }
});

test('Override… on a PLAN row: the plan question, and Confirm sends the plan override once', async () => {
  const { source, state } = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { audit: audit({ state: 'missing', overridable: true }) })] }));
  const v = await mount(source);
  try {
    await v.click(v.phase('PLAN').querySelector('[data-role="override"]'));
    assert.equal(questionOf(v), 'Override the plan audit of 28j? It will let the plan approval through.');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'override', arguments: { sprint: '28j', step: 'plan' } }]);
  } finally { v.unmount(); }
});

test('Override… on a stage row: the checkpoint question, and Confirm sends the checkpoint override with the stage key', async () => {
  const stages = stagesOf(snap());
  stages[2] = { ...stages[2], audit: audit({ state: 'refused', overridable: true, round: 1, text: 'REFUSE, round 1', hireId: 'h9' }) };
  const { source, state } = stubSource(snap({ stages }));
  const v = await mount(source);
  try {
    await v.click(v.row('3').querySelector('[data-role="override"]'));
    assert.equal(questionOf(v), 'Override the checkpoint audit of 3 of 28j? It will let the stage close and its release through.');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'override', arguments: { sprint: '28j', step: 'checkpoint', stage: '3' } }]);
  } finally { v.unmount(); }
});

test('a SPEC row with a lock draws Sign off disabled with the lock as its title, and a click sends nothing; without a lock it sends sign_off', async () => {
  const locked = stubSource(snap({ phases: [phase('SPEC', { lock: 'the spec audit refused it' }), phase('PLAN')] }));
  const v1 = await mount(locked.source);
  try {
    const b = v1.phase('SPEC').querySelector('[data-role="sign-off"]');
    assert.equal(b.disabled, true);
    assert.equal(b.getAttribute('title'), 'the spec audit refused it');
    await v1.click(b);
    assert.deepEqual(locked.state.commands, []);
  } finally { v1.unmount(); }
  const open = stubSource(snap({ phases: [phase('SPEC', { lock: null }), phase('PLAN')] }));
  const v2 = await mount(open.source);
  try {
    await v2.click(v2.phase('SPEC').querySelector('[data-role="sign-off"]'));
    await v2.click(v2.$('[data-role="confirm-question"]'));
    assert.deepEqual(open.state.commands, [{ name: 'sign_off', arguments: { sprint: '28j', phase: 'SPEC' } }]);
  } finally { v2.unmount(); }
});

test('a PLAN row with a lock draws Approve plan disabled with the lock as its title; without a lock it sends approve_plan', async () => {
  const locked = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { lock: 'the plan audit refused it' })] }));
  const v1 = await mount(locked.source);
  try {
    const b = v1.$('[data-role="approve-plan"]');
    assert.equal(b.disabled, true);
    assert.equal(b.getAttribute('title'), 'the plan audit refused it');
    await v1.click(b);
    assert.deepEqual(locked.state.commands, []);
  } finally { v1.unmount(); }
  const open = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { lock: null })] }));
  const v2 = await mount(open.source);
  try {
    await v2.click(v2.$('[data-role="approve-plan"]'));
    await v2.click(v2.$('[data-role="confirm-question"]'));
    assert.deepEqual(open.state.commands, [{ name: 'approve_plan', arguments: { sprint: '28j' } }]);
  } finally { v2.unmount(); }
});

test('a closed sprint with an overridable audit draws no Override…', async () => {
  const { source } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')], standing: 'closed' }));
  const v = await mount(source);
  try {
    assert.equal(v.$('[data-role="override"]') === null, true, 'a closed sprint draws no Override…');
  } finally { v.unmount(); }
});

test('an old snapshot (the marked-two fixture without its audit and lock keys) draws none of the audit roles', async () => {
  const { source } = stubSource(withoutAudits(fixture('marked-two.json')));
  const v = await mount(source);
  try {
    for (const role of ['phase-audit', 'stage-audit', 'override', 'audit-file']) {
      assert.equal(v.$(`[data-role="${role}"]`) === null, true, `no ${role}`);
    }
  } finally { v.unmount(); }
});
