// Skip audit on the Jawata Sprint Dashboard: his right-click on an overridable audit line offers Skip audit, which asks, then sends override;
// a skipped audit is drawn with his way and date; a signed-off or imported audit and a closed sprint offer none.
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

// A stub source: it answers snapshot() with the snapshot it holds, records every command, and answers each command ok.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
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
    phase: (name) => container.querySelector(`[data-role="phase"][data-phase="${name}"]`),
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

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

/** The marked-two fixture without the audits, with the first sprint's document steps, stages or standing replaced when given. */
function snap({ phases, stages, standing } = {}) {
  const s = withoutAudits(fixture('marked-two.json'));
  const sprint = s.sprints[0];
  sprint.documentSteps = phases ?? DEFAULT_PHASES;
  if (stages) { sprint.stages = stages; }
  if (standing !== undefined) { sprint.standing = standing; }
  return s;
}

const stagesOf = (s) => s.sprints[0].stages;

const questionText = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;

test('a SPEC audit line offers Skip audit in its menu; the click asks the question and sends nothing, and Confirm sends override for the spec', async () => {
  const { source, state } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'refused', text: 'refused by the audit', overridable: true }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    await v.click(v.phase('SPEC').querySelector('[data-role="document-more"]'));
    const entry = v.phase('SPEC').querySelector('[data-role="skip-audit-entry"]');
    assert.ok(entry, 'the SPEC menu holds the skip-audit entry');
    assert.equal(entry.textContent, 'Skip audit');
    await v.click(entry);
    assert.equal(questionText(v), 'Skip the spec audit of 28j? Your sign-off then goes through.');
    assert.deepEqual(state.commands, [], 'nothing is sent before Confirm');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'override', arguments: { sprint: '28j', step: 'spec' } }]);
  } finally { v.unmount(); }
});

test('a PLAN audit line offers Skip audit; Confirm sends override for the plan with the approval question', async () => {
  const { source, state } = stubSource(snap({ phases: [phase('SPEC'), phase('PLAN', { audit: audit({ state: 'refused', text: 'refused by the audit', overridable: true }) })] }));
  const v = await mount(source);
  try {
    await v.click(v.phase('PLAN').querySelector('[data-role="document-more"]'));
    const entry = v.phase('PLAN').querySelector('[data-role="skip-audit-entry"]');
    assert.ok(entry, 'the PLAN menu holds the skip-audit entry');
    await v.click(entry);
    assert.equal(questionText(v), 'Skip the plan audit of 28j? Your approval then goes through.');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'override', arguments: { sprint: '28j', step: 'plan' } }]);
  } finally { v.unmount(); }
});

test('a signed audit and an imported audit that counted offer no Skip audit, on a SPEC row and on a PLAN row', async () => {
  const { source } = stubSource(snap({
    phases: [
      phase('SPEC', { audit: audit({ state: 'signed', overridable: false }) }),
      phase('PLAN', { audit: audit({ state: 'imported', file: '/tmp/plan-audit.md', overridable: false }) }),
    ],
  }));
  const v = await mount(source);
  try {
    await v.click(v.phase('SPEC').querySelector('[data-role="document-more"]'));
    assert.ok(v.phase('SPEC').querySelector('[data-role="document-menu"]'), 'the SPEC menu is open');
    assert.equal(v.phase('SPEC').querySelector('[data-role="skip-audit-entry"]') !== null, false, 'the signed SPEC row of 28j offers no Skip audit');
    await v.click(v.phase('PLAN').querySelector('[data-role="document-more"]'));
    assert.ok(v.phase('PLAN').querySelector('[data-role="document-menu"]'), 'the PLAN menu is open');
    assert.equal(v.phase('PLAN').querySelector('[data-role="skip-audit-entry"]') !== null, false, 'the imported PLAN row of 28j, whose audit counted, offers no Skip audit');
  } finally { v.unmount(); }
});

test('a closed sprint offers no Skip audit even with an overridable audit line', async () => {
  const { source } = stubSource(snap({
    phases: [phase('SPEC', { audit: audit({ state: 'refused', overridable: true }) }), phase('PLAN')],
    standing: 'closed',
  }));
  const v = await mount(source);
  try {
    const more = v.$('[data-role="document-more"], [data-role="closed-document-more"]');
    assert.ok(more, 'the closed sprint draws its document menu');
    await v.click(more);
    assert.equal(v.$$('[data-role="skip-audit-entry"]').length, 0, 'no skip in a closed sprint');
  } finally { v.unmount(); }
});

test('a checkpoint stage whose audit is missing and overridable offers Skip audit in its menu; Confirm sends override with the stage', async () => {
  const base = snap({});
  const stage = { ...stagesOf(base)[0], id: '1.1', checkpoint: 'C1', audit: audit({ state: 'missing', text: 'no audit of the checkpoint', overridable: true }) };
  const { source, state } = stubSource(snap({ stages: [stage] }));
  const v = await mount(source);
  try {
    await v.click(v.row('1.1').querySelector('[data-role="stage-more"]'));
    const entry = v.row('1.1').querySelector('[data-role="skip-audit-entry"]');
    assert.ok(entry, 'the stage menu holds the skip-audit entry');
    await v.click(entry);
    assert.equal(questionText(v), 'Skip the checkpoint audit of stage 1.1? Your sign-off then goes through.');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'override', arguments: { sprint: '28j', step: 'checkpoint', stage: '1.1' } }]);
  } finally { v.unmount(); }
});

test('a SPEC audit skipped by his click draws audit-skipped with the text skipped in the dashboard and the date, and the words as the title', async () => {
  const words = 'Override the spec audit of 28j? It will let the spec sign-off through.';
  const { source } = stubSource(snap({
    phases: [phase('SPEC', { audit: audit({ state: 'refused', overridable: false, skipped: { words, at: '2026-12-29T09:30:00Z', how: 'VIEW' } }) }), phase('PLAN')],
  }));
  const v = await mount(source);
  try {
    const found = v.phase('SPEC').querySelectorAll('[data-role="audit-skipped"]');
    assert.equal(found.length, 1, 'one skipped element in the SPEC row');
    assert.equal(found[0].textContent, 'skipped in the dashboard, 2026-12-29');
    assert.equal(found[0].getAttribute('title'), words);
  } finally { v.unmount(); }
});

test('the other ways read in words: CHAT, TYPED_WORD and IMPORT; a row without skipped draws none', async () => {
  const cases = [
    ['CHAT', 'skipped in the chat, 2026-12-29'],
    ['TYPED_WORD', 'skipped by his typed word, 2026-12-29'],
    ['IMPORT', 'skipped by his sign-off on import, 2026-12-29'],
  ];
  for (const [how, text] of cases) {
    const { source } = stubSource(snap({
      phases: [phase('SPEC', { audit: audit({ state: 'refused', skipped: { words: 'w', at: '2026-12-29T09:30:00Z', how } }) }), phase('PLAN')],
    }));
    const v = await mount(source);
    try {
      assert.equal(v.phase('SPEC').querySelector('[data-role="audit-skipped"]')?.textContent, text, `the way ${how}`);
    } finally { v.unmount(); }
  }
  const { source } = stubSource(snap({ phases: [phase('SPEC', { audit: audit({ state: 'refused' }) }), phase('PLAN')] }));
  const v = await mount(source);
  try {
    assert.equal(v.$$('[data-role="audit-skipped"]').length, 0, 'a row without skipped draws none');
  } finally { v.unmount(); }
});
