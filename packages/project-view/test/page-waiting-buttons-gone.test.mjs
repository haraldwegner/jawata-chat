// T6d2 (R1.2-3): the waiting rows keep their text and lose their buttons; Approve plan goes into the PLAN document row's menu and Release… into the bound stage row's menu.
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

// The base snapshot: one open sprint 28i with stages 2a and 2b, a PLAN document row, and the waiting rows and binding the test gives.
const BASE = fixture('stages-28h-bugfixes.json');
const SIGN_STEP = BASE.sprints[0].documentSteps[0].documentStep;
const PLAN_STEP = { ...BASE.sprints[0].documentSteps[0], documentStep: 'PLAN' };
function withWaiting(rows, { binds = null, stages = ['2a'] } = {}) {
  const sprint = BASE.sprints[0];
  return {
    ...BASE,
    closed: [],
    releaseWordBindsTo: binds,
    waitingForYou: rows,
    sprints: [{
      ...sprint,
      name: '28i',
      standing: 'open',
      documentSteps: [sprint.documentSteps[0], PLAN_STEP],
      stages: stages.map(id => ({ ...sprint.stages[0], id })),
      progress: [{ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, stages }],
    }],
  };
}

const signRow = { kind: 'signOff', sprint: '28i', documentStep: SIGN_STEP };
const approveRow = { kind: 'approvePlan', sprint: '28i' };
const releaseRow = { kind: 'release', sprint: '28i', stage: '2a' };
const RELEASE_TITLE = 'Your release word for R2a. It asks once more before it does anything; then the word is recorded with the time and the exact commits, and jawata releases.';

async function drawWith(snapshot) {
  const commands = [];
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand(command) { commands.push(command); }, onOpen() {} }));
  });
  return {
    commands,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('(1) the waiting rows keep their text and draw no waiting-sign-off, no waiting-approve-plan and no Release… button', async () => {
  const v = await drawWith(withWaiting([signRow, approveRow, releaseRow], { binds: { sprint: '28i', stage: '2a' } }));
  try {
    const rows = v.$$('[data-role="waiting-row"]');
    assert.equal(rows.length, 3, 'three waiting rows are drawn');
    assert.ok(rows[0].textContent.startsWith('Sign off the '), 'the signOff row keeps its text');
    assert.ok(rows[1].textContent.startsWith('Approve the plan of 28i'), 'the approvePlan row keeps its text');
    assert.ok(rows[2].textContent.startsWith('28i · R2a release sign-off'), 'the release row keeps its text');
    assert.ok(v.$('[data-role="waiting-sign-off"]') === null, 'no waiting-sign-off button is drawn');
    assert.ok(v.$('[data-role="waiting-approve-plan"]') === null, 'no waiting-approve-plan button is drawn');
    const release = [...v.$$('[data-role="waiting-row"] button')].find(b => b.textContent === 'Release…') ?? null;
    assert.ok(release === null, 'no Release… button is drawn inside a waiting row');
  } finally { v.dispose(); }
});

test('(2) the PLAN document row menu holds doc-approve-plan-entry "Approve plan…"; its click asks in the PLAN row and Confirm sends approve_plan once', async () => {
  const v = await drawWith(withWaiting([approveRow]));
  try {
    const planRow = v.$('[data-role="phase"][data-phase="PLAN"]');
    assert.ok(planRow, 'the PLAN document row is drawn');
    await v.click(planRow.querySelector('[data-role="document-more"]'));
    const entry = planRow.querySelector('[data-role="doc-approve-plan-entry"]');
    assert.ok(entry, 'the PLAN menu holds the approve-plan entry');
    assert.equal(entry.textContent, 'Approve plan…', 'the entry reads "Approve plan…"');
    assert.equal(entry.getAttribute('title'), 'Approves this plan as yours. You are asked first.', 'the entry carries the approve title');
    await v.click(entry);
    const text = v.$('[data-phase="PLAN"] [data-role="question-text"]');
    assert.ok(text, 'the question is asked in the PLAN row');
    assert.equal(text.textContent, 'Approve the plan of 28i?', 'the question reads Approve the plan of 28i?');
    await v.click(v.$('[data-phase="PLAN"] [data-role="confirm-question"]'));
    assert.equal(v.commands.length, 1, 'Confirm sends one command');
    assert.equal(v.commands[0].name, 'approve_plan', 'the command is approve_plan');
    assert.deepEqual(v.commands[0].arguments, { sprint: '28i' }, 'it names the sprint only');
  } finally { v.dispose(); }
});

test('(2b) with no waiting approvePlan row the PLAN menu holds no doc-approve-plan-entry', async () => {
  const v = await drawWith(withWaiting([signRow]));
  try {
    const planRow = v.$('[data-role="phase"][data-phase="PLAN"]');
    assert.ok(planRow, 'the PLAN document row is drawn');
    const more = planRow.querySelector('[data-role="document-more"]');
    if (more) await v.click(more);
    assert.ok(planRow.querySelector('[data-role="doc-approve-plan-entry"]') === null, 'the PLAN menu holds no approve-plan entry');
  } finally { v.dispose(); }
});

test('(3) an approvePlan row for phase 2e: the entry reads "Approve plan of phase 2e…", its title is the row reason, Confirm sends approve_plan with sprint and phase', async () => {
  const reason = 'The phase has no audit yet.';
  const v = await drawWith(withWaiting([{ kind: 'approvePlan', sprint: '28i', phase: '2e', reason }]));
  try {
    const planRow = v.$('[data-role="phase"][data-phase="PLAN"]');
    await v.click(planRow.querySelector('[data-role="document-more"]'));
    const entry = planRow.querySelector('[data-role="doc-approve-plan-entry"]');
    assert.ok(entry, 'the PLAN menu holds the approve-plan entry');
    assert.equal(entry.textContent, 'Approve plan of phase 2e…', 'the entry names the phase');
    assert.equal(entry.getAttribute('title'), reason, 'the entry title is the row reason');
    await v.click(entry);
    assert.equal(v.$('[data-phase="PLAN"] [data-role="question-text"]').textContent, 'Approve the plan of phase 2e of 28i?', 'the question names the phase');
    await v.click(v.$('[data-phase="PLAN"] [data-role="confirm-question"]'));
    assert.deepEqual(v.commands, [{ name: 'approve_plan', arguments: { sprint: '28i', phase: '2e' } }], 'Confirm sends approve_plan with sprint and phase once');
  } finally { v.dispose(); }
});

test('(4) with releaseWordBindsTo naming 28i 2a, the menu of stage row 2a holds release-entry "Release…"; its click asks inside the row and Confirm sends give_order RELEASE once', async () => {
  const v = await drawWith(withWaiting([], { binds: { sprint: '28i', stage: '2a' }, stages: ['2a', '2b'] }));
  try {
    const row = v.$('[data-role="stage-row"][data-stage-id="2a"]');
    assert.ok(row, 'stage row 2a is drawn');
    await v.click(row.querySelector('[data-role="stage-more"]'));
    const entry = row.querySelector('[data-role="release-entry"]');
    assert.ok(entry, 'the menu of 2a holds the release entry');
    assert.equal(entry.textContent, 'Release…', 'the entry reads "Release…"');
    assert.equal(entry.getAttribute('title'), RELEASE_TITLE, 'the entry carries the release title');
    await v.click(entry);
    const text = row.querySelector('[data-role="question-text"]');
    assert.ok(text, 'the question is asked inside stage row 2a');
    assert.equal(text.textContent, 'Release R2a now?', 'the question reads Release R2a now?');
    await v.click(row.querySelector('[data-role="confirm-question"]'));
    assert.deepEqual(v.commands, [{ name: 'give_order', arguments: { kind: 'RELEASE', subject: '2a' } }], 'Confirm sends give_order RELEASE once');
  } finally { v.dispose(); }
});

test('(4b) the menu of a stage that is not the bound one holds no release-entry', async () => {
  const v = await drawWith(withWaiting([], { binds: { sprint: '28i', stage: '2a' }, stages: ['2a', '2b'] }));
  try {
    const row = v.$('[data-role="stage-row"][data-stage-id="2b"]');
    assert.ok(row, 'stage row 2b is drawn');
    await v.click(row.querySelector('[data-role="stage-more"]'));
    assert.ok(row.querySelector('[data-role="release-entry"]') === null, 'the menu of 2b holds no release entry');
  } finally { v.dispose(); }
});

test('(4c) with releaseWordBindsTo null no stage menu holds a release-entry', async () => {
  const v = await drawWith(withWaiting([], { binds: null, stages: ['2a'] }));
  try {
    const row = v.$('[data-role="stage-row"][data-stage-id="2a"]');
    assert.ok(row, 'stage row 2a is drawn');
    await v.click(row.querySelector('[data-role="stage-more"]'));
    assert.ok(row.querySelector('[data-role="release-entry"]') === null, 'the menu of 2a holds no release entry');
  } finally { v.dispose(); }
});
