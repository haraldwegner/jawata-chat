// PM10: the showstopper entry under "Waiting for you" (28i R1.1, C2c page half, T2).
// The snapshot is built by hand from marked-two.json: its waitingForYou holds one showstopper row in the engine's shape; no fixture file is edited.
// D15: one click sends nothing, Confirm sends it. A refused audit and a red test make no entry.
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

const { ProjectView, isProjectSnapshot } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

/** The showstopper row as the engine sends it (design section 6). */
const showstopperRow = (sprint, overrides = {}) => ({
  kind: 'showstopper',
  sprint,
  id: 'ss-1',
  stage: '2',
  documentStep: null,
  step: { gate: 'CHECKPOINT', checkpoint: 'C2', phase: '' },
  rounds: 3,
  watch: 'the architect watched round 3',
  requirement: 'the checkpoint audit must read the new report',
  noErrorFound: false,
  said: 'the audit refused three rounds',
  choices: [
    { index: 0, label: 'Fix it', means: 'main orders the fix', kind: 'ORDER' },
    { index: 1, label: 'Analyse', means: 'main analyses the refusal', kind: 'ORDER' },
    { index: 2, label: 'Go on', means: 'the checkpoint goes through', kind: 'OVERRIDE' },
  ],
  ...overrides,
});

/** marked-two.json with one showstopper row in waitingForYou. */
const withShowstopper = (overrides = {}) => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  snapshot.waitingForYou = [showstopperRow(snapshot.sprints[0].name, overrides)];
  return snapshot;
};

/** Draws the page; collects the commands and prompts it sends. The caller disposes it. */
async function drawWith(snapshot, props = {}) {
  const sent = { commands: [], prompts: [] };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, {
      snapshot, onCommand: c => sent.commands.push(c), onOpen() {}, ...props,
    }));
  });
  return {
    container, sent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (element) => { await act(async () => { element.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const ROW = '[data-role="waiting-row"][data-kind="showstopper"]';

test('the showstopper row is drawn under Waiting for you with the lead, Needs:, Architect: and the said text, one part to a line, in that order (P8)', async () => {
  const snapshot = withShowstopper();
  const sprint = snapshot.sprints[0].name;
  const v = await drawWith(snapshot);
  try {
    assert.ok(v.$('[data-role="waiting"]'), 'the section Waiting for you is drawn');
    const rows = v.$$(ROW);
    assert.equal(rows.length, 1, 'one showstopper row');
    assert.ok(v.$('[data-role="waiting"]').contains(rows[0]), 'the row is under Waiting for you');
    const lead = rows[0].querySelector('[data-role="showstopper-lead"]');
    assert.ok(lead !== null, 'the lead is drawn');
    assert.equal(lead.textContent, `Stopped: ${sprint} 2 after 3 audit rounds`);
    assert.equal(rows[0].querySelector('[data-role="showstopper-requirement"]').textContent, 'Needs: the checkpoint audit must read the new report');
    assert.equal(rows[0].querySelector('[data-role="showstopper-watch"]').textContent, 'Architect: the architect watched round 3');
    assert.equal(rows[0].querySelector('[data-role="showstopper-said"]').textContent, 'the audit refused three rounds');
    const parts = ['lead', 'requirement', 'watch', 'said'].map(p => rows[0].querySelector(`[data-role="showstopper-${p}"]`));
    assert.deepEqual(parts.map(p => ['DIV', 'P'].includes(p.tagName)), [true, true, true, true], `each part is a block element of its own (found ${parts.map(p => p.tagName).join(', ')})`);
    for (let i = 0; i + 1 < parts.length; i += 1) {
      assert.ok((parts[i].compareDocumentPosition(parts[i + 1]) & 4) !== 0, `part ${i + 1} follows part ${i}`);
    }
    assert.ok(rows[0].querySelector('[data-role="showstopper-where"]') === null, 'no showstopper-where');
    assert.ok(rows[0].querySelector('[data-role="showstopper-rounds"]') === null, 'no showstopper-rounds');
  } finally { v.dispose(); }
});

test('one round reads after 1 audit round in the lead', async () => {
  const v = await drawWith(withShowstopper({ rounds: 1 }));
  try {
    assert.ok(v.$(`${ROW} [data-role="showstopper-lead"]`).textContent.endsWith(' after 1 audit round'), 'singular');
  } finally { v.dispose(); }
});

test('the lead names the document step when the row has no stage, and only the sprint when it has neither', async () => {
  const snapshot = withShowstopper({ stage: null, documentStep: 'SPEC' });
  const sprint = snapshot.sprints[0].name;
  const doc = await drawWith(snapshot);
  try {
    assert.equal(doc.$(`${ROW} [data-role="showstopper-lead"]`).textContent, `Stopped: ${sprint} spec after 3 audit rounds`);
  } finally { doc.dispose(); }
  const none = await drawWith(withShowstopper({ stage: null, documentStep: null }));
  try {
    assert.equal(none.$(`${ROW} [data-role="showstopper-lead"]`).textContent, `Stopped: ${sprint} after 3 audit rounds`);
  } finally { none.dispose(); }
});

test('with an empty watch the row draws no Architect: line', async () => {
  const v = await drawWith(withShowstopper({ watch: '' }));
  try {
    assert.ok(v.$(`${ROW} [data-role="showstopper-watch"]`) === null, 'no watch part');
    assert.ok(!v.$(ROW).textContent.includes('Architect:'), 'no Architect: label');
  } finally { v.dispose(); }
});

test('the row draws one choice button per choice, in the engine\'s order, with label, means as title and index', async () => {
  const v = await drawWith(withShowstopper());
  try {
    const buttons = v.$$(`${ROW} [data-role="showstopper-choice"]`);
    assert.deepEqual(buttons.map(b => b.textContent), ['Fix it', 'Analyse', 'Go on']);
    assert.deepEqual(buttons.map(b => b.getAttribute('title')), ['main orders the fix', 'main analyses the refusal', 'the checkpoint goes through']);
    assert.deepEqual(buttons.map(b => b.getAttribute('data-choice-index')), ['0', '1', '2']);
    assert.ok(buttons.every(b => b.tagName === 'BUTTON'), 'each choice is a button');
  } finally { v.dispose(); }
});

test('one click on a choice sends nothing and opens its question in the row; Cancel sends nothing', async () => {
  const v = await drawWith(withShowstopper());
  try {
    const row = v.$(ROW);
    await v.click(row.querySelectorAll('[data-role="showstopper-choice"]')[1]);
    assert.deepEqual(v.sent.commands, [], 'a click sends no command');
    assert.deepEqual(v.sent.prompts, [], 'a click sends no prompt');
    const questions = v.$$('[data-role="question"]');
    assert.equal(questions.length, 1, 'one question is open');
    assert.ok(row.contains(questions[0]), 'the question is in the row');
    assert.equal(questions[0].querySelector('[data-role="question-text"]').textContent, 'Analyse? main analyses the refusal');
    await v.click(row.querySelector('[data-role="cancel-question"]'));
    assert.deepEqual(v.sent.commands, [], 'Cancel sends nothing');
    assert.deepEqual(v.sent.prompts, [], 'Cancel sends no prompt');
    assert.equal(v.$('[data-role="question"]'), null, 'Cancel ends the question');
  } finally { v.dispose(); }
});

for (const index of [0, 1, 2]) {
  test(`Confirm on choice ${index} sends exactly one decide command with the index the engine sent, and no prompt`, async () => {
    const snapshot = withShowstopper();
    const sprint = snapshot.sprints[0].name;
    const v = await drawWith(snapshot);
    try {
      const row = v.$(ROW);
      await v.click(row.querySelectorAll('[data-role="showstopper-choice"]')[index]);
      assert.deepEqual(v.sent.commands, [], 'nothing is sent before Confirm');
      await v.click(row.querySelector('[data-role="confirm-question"]'));
      assert.deepEqual(v.sent.commands, [{ name: 'decide', arguments: { sprint, showstopper: 'ss-1', choice: index } }]);
      assert.deepEqual(v.sent.prompts, [], 'nothing is sent to the chat\'s input');
    } finally { v.dispose(); }
  });
}

test('a row with noErrorFound true carries data-no-error and shows the engine\'s said; a row with false carries none and no typed text', async () => {
  const yes = await drawWith(withShowstopper({ noErrorFound: true, said: 'no error found, analyse' }));
  try {
    const row = yes.$(ROW);
    assert.equal(row.getAttribute('data-no-error'), 'true');
    assert.equal(row.querySelector('[data-role="showstopper-said"]').textContent, 'no error found, analyse');
  } finally { yes.dispose(); }
  const no = await drawWith(withShowstopper({ noErrorFound: false }));
  try {
    const row = no.$(ROW);
    assert.equal(row.hasAttribute('data-no-error'), false, 'no data-no-error attribute');
    assert.ok(!/no error found/i.test(row.textContent), 'the page types no "no error found"');
  } finally { no.dispose(); }
});

test('a refused spec audit and a stage at 0 of 2 with no waitingForYou make no section and no showstopper row', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const spec = snapshot.sprints[0].documentSteps.find(d => d.documentStep === 'SPEC');
  spec.audit.state = 'refused';
  spec.audit.text = 'the audit refused the spec';
  assert.equal(typeof spec.lock, 'string', 'the refused step carries a lock text');
  snapshot.sprints[0].stages[0].bar = { passed: 0, entered: 2 };
  snapshot.waitingForYou = [];
  assert.equal(isProjectSnapshot(snapshot), true, 'the snapshot is a snapshot');
  const v = await drawWith(snapshot);
  try {
    assert.equal(v.$('[data-role="waiting"]'), null, 'no Waiting for you section');
    assert.equal(v.$$(ROW).length, 0, 'no showstopper row');
  } finally { v.dispose(); }
});

test('an order of the kind DECISION is drawn in the Orders list as Carry out your decision', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  snapshot.orders = [{ id: 'o-1', kind: 'DECISION', state: 'WAITING', words: 'w', waits: '', withdrawable: true }];
  const v = await drawWith(snapshot);
  try {
    const rows = v.$$('[data-role="orders"] [data-role="order-row"]');
    assert.equal(rows.length, 1);
    assert.ok(rows[0].textContent.startsWith('Carry out your decision'), `the order row reads "${rows[0].textContent}"`);
  } finally { v.dispose(); }
});

test('the guard accepts the showstopper snapshot and refuses it without choices, with a text index, a text rounds, or a text noErrorFound', () => {
  assert.equal(isProjectSnapshot(withShowstopper()), true, 'accepted');
  const lacksChoices = withShowstopper();
  delete lacksChoices.waitingForYou[0].choices;
  assert.equal(isProjectSnapshot(lacksChoices), false, 'refused without choices');
  const textIndex = withShowstopper();
  textIndex.waitingForYou[0].choices[0].index = '0';
  assert.equal(isProjectSnapshot(textIndex), false, 'refused with a text index');
  assert.equal(isProjectSnapshot(withShowstopper({ rounds: '3' })), false, 'refused with a text rounds');
  assert.equal(isProjectSnapshot(withShowstopper({ noErrorFound: 'false' })), false, 'refused with a text noErrorFound');
});
