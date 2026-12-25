// The page's Waiting for you list: a signOff row asks Sign off <phase> of <sprint> and sends sign_off, an approvePlan row asks Approve the plan
// of <sprint> and sends approve_plan, and a release row (with or without kind) is drawn as it always was. Nothing is sent before Confirm.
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

// The marked-two fixture (sprint 28j) with its waitingForYou replaced by the rows the test writes.
const withWaiting = (rows) => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  snapshot.waitingForYou = rows;
  return snapshot;
};
const waitingRows = (v) => v.$$('[data-role="waiting-row"]');
// The snapshot with the DESIGN document given a path, so its menu draws the sign-off entry (an entry needs a document to sign).
const withDesignDocument = (rows) => {
  const snapshot = withWaiting(rows);
  for (const sprint of snapshot.sprints) {
    for (const p of sprint.documentSteps ?? []) {
      if (p.documentStep === 'DESIGN' && p.document === '') { p.document = 'C:/plans/28j/design.md'; }
    }
  }
  return snapshot;
};
const questionText = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;
// Opens the document menu of one document row and returns that row: the entries of the menu are drawn while it is open.
const docMenu = async (v, phase) => {
  await v.click(v.$(`[data-role="phase"][data-phase="${phase}"] [data-role="document-more"]`));
  return v.$(`[data-role="phase"][data-phase="${phase}"]`);
};

test('a signOff row of 28j for DESIGN reads Sign off the design of 28j; its button asks the question and sends nothing, Confirm sends sign_off once', async () => {
  const { source, state } = stubSource(withDesignDocument([{ kind: 'signOff', sprint: '28j', documentStep: 'DESIGN' }]));
  const v = await mount(source);
  try {
    const rows = waitingRows(v);
    assert.equal(rows.length, 1, 'one waiting row');
    assert.ok(rows[0].textContent.startsWith('Sign off the design of 28j'), rows[0].textContent);
    const designRow = await docMenu(v, 'DESIGN');
    const button = designRow.querySelector('[data-role="doc-sign-off-entry"]');
    assert.ok(button, 'the DESIGN menu holds the sign-off entry');
    assert.equal(button.textContent, 'Sign off…');
    await v.click(button);
    assert.deepEqual(state.commands, [], 'the entry sends nothing');
    assert.equal(questionText(v), 'Sign off the design of 28j?');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'sign_off', arguments: { sprint: '28j', documentStep: 'DESIGN' } }]);
  } finally { v.unmount(); }
});

test('on a signOff row, Sign off then Cancel sends nothing and closes the question', async () => {
  const { source, state } = stubSource(withDesignDocument([{ kind: 'signOff', sprint: '28j', documentStep: 'DESIGN' }]));
  const v = await mount(source);
  try {
    await v.click((await docMenu(v, 'DESIGN')).querySelector('[data-role="doc-sign-off-entry"]'));
    assert.equal(questionText(v), 'Sign off the design of 28j?');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    assert.equal(v.$('[data-role="question"]'), null, 'the question is closed');
  } finally { v.unmount(); }
});

test('six signOff rows, one per phase, read the brainstorm, the spec, the audit, the sign-off, the design and the plan of 28j, in that order', async () => {
  const phases = ['BRAINSTORM', 'SPEC', 'AUDIT', 'SIGN_OFF', 'DESIGN', 'PLAN'];
  const words = ['brainstorm', 'spec', 'audit', 'sign-off', 'design', 'plan'];
  const { source } = stubSource(withWaiting(phases.map(documentStep => ({ kind: 'signOff', sprint: '28j', documentStep }))));
  const v = await mount(source);
  try {
    const texts = waitingRows(v).map(row => row.textContent);
    assert.equal(texts.length, 6, 'six waiting rows');
    words.forEach((word, i) => {
      assert.ok(texts[i].startsWith(`Sign off the ${word} of 28j`), `row ${i}: ${texts[i]}`);
    });
  } finally { v.unmount(); }
});

test('an approvePlan row of 28j reads Approve the plan of 28j; its button sends nothing, Cancel sends nothing, Confirm sends approve_plan once', async () => {
  const { source, state } = stubSource(withWaiting([{ kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN' }]));
  const v = await mount(source);
  try {
    const rows = waitingRows(v);
    assert.equal(rows.length, 1, 'one waiting row');
    assert.ok(rows[0].textContent.startsWith('Approve the plan of 28j'), rows[0].textContent);
    const planRow = await docMenu(v, 'PLAN');
    const button = planRow.querySelector('[data-role="doc-approve-plan-entry"]');
    assert.ok(button, 'the PLAN menu holds the approve-plan entry');
    assert.equal(button.textContent, 'Approve plan…');
    await v.click(button);
    assert.deepEqual(state.commands, [], 'the entry sends nothing');
    assert.equal(questionText(v), 'Approve the plan of 28j?');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    await v.click((await docMenu(v, 'PLAN')).querySelector('[data-role="doc-approve-plan-entry"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'approve_plan', arguments: { sprint: '28j' } }]);
  } finally { v.unmount(); }
});

const phaseRow = (phase) => ({ kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN', phase, reason: `the plan of phase ${phase} waits for his approval` });

test('two approvePlan rows of phases P1 and P2 of 28j read Approve the plan of phase <p> of 28j, carry the engine reason as the button mouseover and have two keys', async () => {
  const { source } = stubSource(withWaiting([phaseRow('P1'), phaseRow('P2')]));
  const errors = [];
  const original = console.error;
  console.error = (...args) => { errors.push(args.map(a => String(a)).join(' ')); };
  let v;
  let rows;
  try {
    v = await mount(source);
    const planRow = await docMenu(v, 'PLAN');
    const entries = [...planRow.querySelectorAll('[data-role="doc-approve-plan-entry"]')];
    rows = waitingRows(v).map((row, i) => ({
      text: row.textContent,
      title: entries[i]?.getAttribute('title') ?? null,
    }));
  } finally {
    if (v) { v.unmount(); }
    console.error = original;
  }
  const keyWarnings = errors.filter(e => /same key|should be unique|unique "key"/i.test(e));
  assert.deepEqual(keyWarnings, [], 'no duplicate key warning is printed');
  assert.equal(rows.length, 2, 'two waiting rows');
  ['P1', 'P2'].forEach((p, i) => {
    assert.ok(rows[i].text.startsWith(`Approve the plan of phase ${p} of 28j`), rows[i].text);
    assert.equal(rows[i].title, `the plan of phase ${p} waits for his approval`);
  });
});

test('on an approvePlan row of phase P1 the button asks the question of the phase, Confirm sends approve_plan with sprint 28j and phase P1 once; the row of P2 sends phase P2', async () => {
  const { source, state } = stubSource(withWaiting([phaseRow('P1'), phaseRow('P2')]));
  const v = await mount(source);
  try {
    await v.click((await docMenu(v, 'PLAN')).querySelectorAll('[data-role="doc-approve-plan-entry"]')[0]);
    assert.deepEqual(state.commands, [], 'the entry sends nothing');
    assert.equal(questionText(v), 'Approve the plan of phase P1 of 28j?');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'approve_plan', arguments: { sprint: '28j', phase: 'P1' } }]);
    await v.click((await docMenu(v, 'PLAN')).querySelectorAll('[data-role="doc-approve-plan-entry"]')[1]);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands.slice(1), [{ name: 'approve_plan', arguments: { sprint: '28j', phase: 'P2' } }]);
  } finally { v.unmount(); }
});

test('a list of a release row without kind, a signOff row and an approvePlan row draws three waiting rows in that order, the first reading 28j · R1 release sign-off', async () => {
  const { source } = stubSource(withWaiting([
    { sprint: '28j', stage: '1', state: 'ready' },
    { kind: 'signOff', sprint: '28j', documentStep: 'DESIGN' },
    { kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN' },
  ]));
  const v = await mount(source);
  try {
    const texts = waitingRows(v).map(row => row.textContent);
    assert.equal(texts.length, 3, 'three waiting rows');
    assert.ok(texts[0].startsWith('28j · R1 release sign-off'), texts[0]);
    assert.ok(texts[1].startsWith('Sign off the design of 28j'), texts[1]);
    assert.ok(texts[2].startsWith('Approve the plan of 28j'), texts[2]);
  } finally { v.unmount(); }
});

test('a release row with kind release reads 28j · R1 release sign-off as a release row does', async () => {
  const { source } = stubSource(withWaiting([{ kind: 'release', sprint: '28j', stage: '1', state: 'ready' }]));
  const v = await mount(source);
  try {
    const rows = waitingRows(v);
    assert.equal(rows.length, 1, 'one waiting row');
    assert.ok(rows[0].textContent.startsWith('28j · R1 release sign-off'), rows[0].textContent);
  } finally { v.unmount(); }
});
