// The audit rows of design D19 and the Override… of D18 on the project page: each phase and checkpoint row shows its audit, the warning
// colour marks the states that are not audited, an overridable row offers no Override… (it lives only in a showstopper entry), and a locked step is greyed.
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

const phase = (name, over = {}) => ({ documentStep: name, state: 'DONE', document: `${name.toLowerCase()}.md`, documentMissing: false, ...over });
const DEFAULT_PHASES = [phase('SPEC'), phase('PLAN')];

/** A copy of a snapshot as the engine wrote it before the audit rows: no `audit` on a phase or a stage, and no `lock` on a phase. */
function withoutAudits(snapshot) {
  const copy = structuredClone(snapshot);
  for (const sprint of copy.sprints) {
    for (const p of sprint.documentSteps) { delete p.audit; delete p.lock; }
    for (const st of sprint.stages) { delete st.audit; }
  }
  return copy;
}

/** The marked-two fixture without the audits the engine now writes into it, with the first sprint's phases, stages or standing replaced when given. */
function snap({ phases, stages, standing } = {}) {
  const s = withoutAudits(fixture('marked-two.json'));
  const sprint = s.sprints[0];
  sprint.documentSteps = phases ?? DEFAULT_PHASES;
  if (stages) { sprint.stages = stages; }
  if (standing !== undefined) { sprint.standing = standing; }
  return s;
}

const stagesOf = (s) => s.sprints[0].stages;

test('a SPEC phase row with a signed audit draws its text, with data-audit-state signed and no warning', async () => {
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

test('a stage row with an audit puts its audit words in the checkpoint mark mouseover, not in its menu (P17, D19)', async () => {
  const stages = stagesOf(snap());
  stages[2] = { ...stages[2], checkpoint: stages[2].checkpoint || 'checkpoint 1', audit: audit({ state: 'missing', text: 'not audited', against: 'plan.md at 0123456789ab', hireId: null, round: null, file: 'R1-audit.md' }) };
  const { source } = stubSource(snap({ stages }));
  const v = await mount(source);
  try {
    const row = v.row('3');
    assert.ok(row.querySelector('[data-role="stage-audit"]') === null, 'no stage-audit element');
    assert.ok(row.querySelector('[data-role="stage-audit-against"]') === null, 'no stage-audit-against element');
    assert.ok(row.querySelector('[data-role="stage-audit-file"]') === null, 'no stage-audit-file element');
    assert.equal(row.querySelector('[data-role="row-menu"]')?.textContent.includes('not audited') ?? false, false, 'the audit words are not in the stage menu');
    assert.ok(row.querySelector('[data-role="checkpoint-audit"]') === null, 'the checkpoint row draws no checkpoint-audit element');
    assert.ok(row.querySelector('[data-role="checkpoint-mark"]').getAttribute('title').endsWith('not audited'), 'the audit words are in the checkpoint mark mouseover');
  } finally { v.unmount(); }
});

test('an audit not overridable, and a missing or null audit, draw no Override…; an overridable audit on SPEC draws none either', async () => {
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
    assert.equal(v3.phase('SPEC').querySelector('[data-role="override"]') === null, true,'the SPEC row of an overridable audit draws no Override…');
  } finally { v3.unmount(); }
});

test('an overridable audit on a phase that is neither SPEC nor PLAN draws no Override…, and the AUDIT step draws no row (T6b)', async () => {
  const { source } = stubSource(snap({ phases: [phase('AUDIT', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    assert.ok(v.phase('AUDIT') === null, 'no AUDIT row is drawn');
    assert.ok(v.$('[data-role="override"]') === null, 'no Override… is drawn');
  } finally { v.unmount(); }
});

const noOverrideCommand = state => state.commands.every(c => c.name !== 'override');

test('an overridable audit draws no Override… on a SPEC row', async () => {
  const { source, state } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    assert.equal(v.phase('SPEC').querySelector('[data-role="override"]') === null, true,'the SPEC row draws no Override…');
    assert.equal(noOverrideCommand(state), true, 'no override command is sent');
  } finally { v.unmount(); }
});

test('an overridable audit draws no Override… on a PLAN row', async () => {
  const { source, state } = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { audit: audit({ state: 'missing', overridable: true }) })] }));
  const v = await mount(source);
  try {
    assert.equal(v.phase('PLAN').querySelector('[data-role="override"]') === null, true,'the PLAN row draws no Override…');
    assert.equal(noOverrideCommand(state), true, 'no override command is sent');
  } finally { v.unmount(); }
});

test('an overridable audit draws no Override… on a stage row', async () => {
  const stages = stagesOf(snap());
  stages[2] = { ...stages[2], audit: audit({ state: 'refused', overridable: true, round: 1, text: 'REFUSE, round 1', hireId: 'h9' }) };
  const { source, state } = stubSource(snap({ stages }));
  const v = await mount(source);
  try {
    assert.equal(v.row('3').querySelector('[data-role="override"]') === null, true,'the stage row draws no Override…');
    assert.equal(noOverrideCommand(state), true, 'no override command is sent');
  } finally { v.unmount(); }
});

/** A snapshot whose waiting list holds a signOff row of the sprint's SPEC step. */
const waitingSpec = (over) => { const s = snap(over); s.waitingForYou = [{ kind: 'signOff', sprint: '28j', documentStep: 'SPEC' }]; return s; };

test('a document row menu holds Sign off… only when a signOff waiting row names that sprint and document step (P14); every document menu holds Open the document (T6b)', async () => {
  const none = stubSource(snap({ phases: [phase('SPEC', { lock: null }), phase('PLAN', { lock: null })] }));
  const v1 = await mount(none.source);
  try {
    assert.ok(v1.$('[data-role="sign-off"]') === null, 'no plain Sign off button is drawn');
    await v1.click(v1.phase('SPEC').querySelector('[data-role="document-more"]'));
    assert.ok(v1.phase('SPEC').querySelector('[data-role="doc-sign-off-entry"]') === null, 'the SPEC menu holds no Sign off… when nothing waits');
    assert.ok(v1.phase('SPEC').querySelector('[data-role="doc-open-entry"]'), 'the SPEC menu holds Open the document');
    await v1.click(v1.phase('PLAN').querySelector('[data-role="document-more"]'));
    assert.ok(v1.phase('PLAN').querySelector('[data-role="doc-open-entry"]'), 'the PLAN menu holds Open the document');
  } finally { v1.unmount(); }
  const waits = stubSource(waitingSpec({ phases: [phase('SPEC', { lock: null }), phase('PLAN', { lock: null })] }));
  const v2 = await mount(waits.source);
  try {
    await v2.click(v2.phase('SPEC').querySelector('[data-role="document-more"]'));
    assert.ok(v2.phase('SPEC').querySelector('[data-role="doc-sign-off-entry"]'), 'the waiting document menu holds Sign off…');
    await v2.click(v2.phase('PLAN').querySelector('[data-role="document-more"]'));
    assert.ok(v2.phase('PLAN').querySelector('[data-role="doc-sign-off-entry"]') === null, 'the other document menu holds none');
  } finally { v2.unmount(); }
});

test('a SPEC menu with a lock draws Sign off… disabled with the lock as its title, and a click sends nothing; without a lock it asks and Confirm sends sign_off (T6b)', async () => {
  const locked = stubSource(waitingSpec({ phases: [phase('SPEC', { lock: 'the spec audit refused it' }), phase('PLAN')] }));
  const v1 = await mount(locked.source);
  try {
    await v1.click(v1.phase('SPEC').querySelector('[data-role="document-more"]'));
    const b = v1.phase('SPEC').querySelector('[data-role="doc-sign-off-entry"]');
    assert.equal(b.disabled, true);
    assert.equal(b.getAttribute('title'), 'the spec audit refused it');
    await v1.click(b);
    assert.deepEqual(locked.state.commands, []);
  } finally { v1.unmount(); }
  const open = stubSource(waitingSpec({ phases: [phase('SPEC', { lock: null }), phase('PLAN')] }));
  const v2 = await mount(open.source);
  try {
    await v2.click(v2.phase('SPEC').querySelector('[data-role="document-more"]'));
    await v2.click(v2.phase('SPEC').querySelector('[data-role="doc-sign-off-entry"]'));
    await v2.click(v2.$('[data-role="confirm-question"]'));
    assert.deepEqual(open.state.commands, [{ name: 'sign_off', arguments: { sprint: '28j', documentStep: 'SPEC' } }]);
  } finally { v2.unmount(); }
});

test('the sprint head draws no Approve plan whatever the PLAN lock is (P10); the PLAN row menu sends approve_plan', async () => {
  const locked = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { lock: 'the plan audit refused it' })] }));
  const v1 = await mount(locked.source);
  try {
    assert.ok(v1.$('[data-role="approve-plan"]') === null, 'no Approve plan in the head of an open sprint with a locked plan');
  } finally { v1.unmount(); }
  for (const standing of ['imported', 'closed']) {
    const other = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { lock: null })], standing }));
    const v = await mount(other.source);
    try {
      assert.ok(v.$('[data-role="approve-plan"]') === null, `no Approve plan in the head of a ${standing} sprint`);
    } finally { v.unmount(); }
  }
  const open = stubSource((() => { const s = snap({ phases: [phase('SPEC'), phase('PLAN', { lock: null })] }); s.waitingForYou = [{ kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN' }]; return s; })());
  const v2 = await mount(open.source);
  try {
    assert.ok(v2.$('[data-role="approve-plan"]') === null, 'no Approve plan in the head when the plan waits either');
    await v2.click(v2.$('[data-role="phase"][data-phase="PLAN"] [data-role="document-more"]'));
    await v2.click(v2.$('[data-role="phase"][data-phase="PLAN"] [data-role="doc-approve-plan-entry"]'));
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

const WARN = 'color: var(--jc-warn, #b58900)';

test('a checkpoint row turns its mark hollow for the four warning states, and puts the audit text in its mouseover (D19)', async () => {
  const warn = ['missing', 'refused', 'otherVersion', 'importedUnsigned'];
  const plain = ['signed', 'imported', 'overridden'];
  for (const word of [...warn, ...plain]) {
    const stages = stagesOf(snap());
    stages[2] = { ...stages[2], checkpoint: 'checkpoint 1', audit: audit({ state: word, text: 'not audited' }) };
    const { source } = stubSource(snap({ stages }));
    const v = await mount(source);
    try {
      const row = v.row('3');
      const mark = row.querySelector('[data-role="checkpoint-mark"]');
      assert.equal(mark.textContent, `${warn.includes(word) ? '◇' : '◆'} checkpoint 1`, `${word}: the mark is hollow for a warning state only`);
      assert.equal(row.querySelector('[data-role="checkpoint-audit"]'), null, `${word} draws no checkpoint-audit element`);
      if (warn.includes(word)) {
        assert.ok(mark.getAttribute('title').endsWith('not audited'), `${word} puts the audit text in the mark's mouseover`);
      } else {
        assert.equal(mark.getAttribute('title'), 'Ends in checkpoint checkpoint 1: audited before its release.', `${word} keeps the plain title`);
      }
    } finally { v.unmount(); }
  }
});

test('a stage with no checkpoint, or with no audit, draws no checkpoint-audit', async () => {
  const noCheckpoint = stagesOf(snap());
  noCheckpoint[2] = { ...noCheckpoint[2], checkpoint: '', audit: audit({ state: 'missing', text: 'not audited' }) };
  const a = stubSource(snap({ stages: noCheckpoint }));
  const v1 = await mount(a.source);
  try {
    assert.equal(v1.row('3').querySelector('[data-role="checkpoint-audit"]'), null, 'no checkpoint draws none');
  } finally { v1.unmount(); }
  const noAudit = stagesOf(snap());
  noAudit[2] = { ...noAudit[2], checkpoint: 'checkpoint 1', audit: null };
  const b = stubSource(snap({ stages: noAudit }));
  const v2 = await mount(b.source);
  try {
    assert.equal(v2.row('3').querySelector('[data-role="checkpoint-audit"]'), null, 'no audit draws none');
  } finally { v2.unmount(); }
});
