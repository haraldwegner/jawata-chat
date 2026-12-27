// R1.2-3 Task B: the sub-line of the release question, drawn from the engine's releaseWordBindsTo as it is sent (ships, checkpoints, checks).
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

const BASE = fixture('stages-28h-bugfixes.json');
const SIGN_STEP = BASE.sprints[0].documentSteps[0];
const RELEASE_ROWS = [{ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, said: '', changedAt: null, changedBy: null, stages: ['2a'] }];

// The sub-line of frame 5: two ships, two checkpoints both passed, 30 of 34 checks.
const FRAME5 = {
  sprint: '28i', stage: '2a', ships: ['2b_1', '2b_2'],
  checkpoints: [{ stage: '2b_1', checkpoint: 'checkpoint 1', passed: true }, { stage: '2b_2', checkpoint: 'checkpoint 2', passed: true }],
  checksPassed: 30, checksEntered: 34,
};

// A snapshot of one open sprint 28i with stage 2a, the given release binding, and the release progress row.
function snap(binds) {
  const sprint = BASE.sprints[0];
  const stage = { ...sprint.stages[0], id: '2a', order: 1 };
  const planStep = { ...SIGN_STEP, documentStep: 'PLAN', document: '' };
  return {
    ...BASE,
    closed: [],
    releaseWordBindsTo: binds,
    waitingForYou: [],
    sprints: [{ ...sprint, name: '28i', standing: 'open', documentSteps: [SIGN_STEP, planStep], stages: [stage], progress: RELEASE_ROWS }],
  };
}

async function drawWith(snapshot) {
  const commands = [];
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand(c) { commands.push(c); }, onOpen() {} }));
  });
  return {
    commands,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: (el) => { act(() => { el.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

// Opens the release row's menu and clicks its Release… entry, so the release question is asked there.
function askFromReleaseRow(v) {
  const releaseLi = v.$('[data-role="progress-row"][data-row="release"]');
  v.click(releaseLi.querySelector('[data-role="release-more"]'));
  v.click(v.$('[data-role="release-row-release-entry"]'));
}

// Opens the first stage menu and clicks its Release… entry.
function askFromStageMenu(v) {
  v.click(v.$$('[data-role="stage-more"]')[0]);
  v.click(v.$('[data-role="release-entry"]'));
}

test('(1) frame 5 from the release row: the question reads "Release R2a now?" and its sub-line the frame sentence', async () => {
  const v = await drawWith(snap(FRAME5));
  try {
    askFromReleaseRow(v);
    assert.equal(v.$('[data-role="question-text"]').textContent, 'Release R2a now?', 'the question text is unchanged');
    assert.equal(v.$('[data-role="question-ships"]').textContent, 'ships 2b_1 and 2b_2 · both checkpoints passed · 30 of 34 steps passed', 'the sub-line is the frame sentence');
  } finally { v.dispose(); }
});

test('(2) frame 5 from the stage menu: the same sub-line', async () => {
  const v = await drawWith(snap(FRAME5));
  try {
    askFromStageMenu(v);
    assert.equal(v.$('[data-role="question-text"]').textContent, 'Release R2a now?', 'the question text is unchanged');
    assert.equal(v.$('[data-role="question-ships"]').textContent, 'ships 2b_1 and 2b_2 · both checkpoints passed · 30 of 34 steps passed', 'the sub-line is the frame sentence');
  } finally { v.dispose(); }
});

test('(3) one of two checkpoints passed gives "1 of 2 checkpoints passed"', async () => {
  const v = await drawWith(snap({
    sprint: '28i', stage: '2a', ships: ['2b_1', '2b_2'],
    checkpoints: [{ stage: '2b_1', checkpoint: 'checkpoint 1', passed: true }, { stage: '2b_2', checkpoint: 'checkpoint 2', passed: false }],
  }));
  try {
    askFromReleaseRow(v);
    assert.equal(v.$('[data-role="question-ships"]').textContent, 'ships 2b_1 and 2b_2 · 1 of 2 checkpoints passed', 'the sub-line reads 1 of 2 checkpoints passed');
  } finally { v.dispose(); }
});

test('(4) one ship and one passed checkpoint with five checks gives "ships 2c · its checkpoint passed · 5 of 5 steps passed"', async () => {
  const v = await drawWith(snap({
    sprint: '28i', stage: '2a', ships: ['2c'],
    checkpoints: [{ stage: '2c', checkpoint: 'checkpoint 1', passed: true }], checksPassed: 5, checksEntered: 5,
  }));
  try {
    askFromReleaseRow(v);
    assert.equal(v.$('[data-role="question-ships"]').textContent, 'ships 2c · its checkpoint passed · 5 of 5 steps passed', 'the sub-line reads as frame 5 reads for one ship');
  } finally { v.dispose(); }
});

test('(5) three ships and three passed checkpoints give "ships 2a, 2b and 2c · all 3 checkpoints passed · ..."', async () => {
  const cp = (s) => ({ stage: s, checkpoint: 'checkpoint 1', passed: true });
  const v = await drawWith(snap({
    sprint: '28i', stage: '2a', ships: ['2a', '2b', '2c'], checkpoints: [cp('2a'), cp('2b'), cp('2c')], checksPassed: 9, checksEntered: 10,
  }));
  try {
    askFromReleaseRow(v);
    assert.equal(v.$('[data-role="question-ships"]').textContent, 'ships 2a, 2b and 2c · all 3 checkpoints passed · 9 of 10 steps passed', 'the sub-line lists three ships and all three checkpoints');
  } finally { v.dispose(); }
});

test('(6) a binding with only sprint and stage draws the question with no question-ships element', async () => {
  const v = await drawWith(snap({ sprint: '28i', stage: '2a' }));
  try {
    askFromReleaseRow(v);
    assert.equal(v.$('[data-role="question-text"]').textContent, 'Release R2a now?', 'the question is drawn');
    assert.ok(v.$('[data-role="question-ships"]') === null, 'no sub-line is drawn for an older engine');
  } finally { v.dispose(); }
});

test('(7) ships [] draws no question-ships element even when checkpoints and counts are present', async () => {
  const v = await drawWith(snap({
    sprint: '28i', stage: '2a', ships: [],
    checkpoints: [{ stage: '2a', checkpoint: 'checkpoint 1', passed: true }], checksPassed: 5, checksEntered: 5,
  }));
  try {
    askFromReleaseRow(v);
    assert.equal(v.$('[data-role="question-text"]').textContent, 'Release R2a now?', 'the question is drawn');
    assert.ok(v.$('[data-role="question-ships"]') === null, 'no sub-line is drawn when ships is empty');
  } finally { v.dispose(); }
});

test('(8) after Cancel no question-ships element is in the page; Confirm still sends give_order RELEASE once', async () => {
  const v = await drawWith(snap(FRAME5));
  try {
    askFromReleaseRow(v);
    v.click(v.$('[data-role="cancel-question"]'));
    assert.ok(v.$('[data-role="question-ships"]') === null, 'Cancel leaves no sub-line in the page');
  } finally { v.dispose(); }
  const w = await drawWith(snap(FRAME5));
  try {
    askFromReleaseRow(w);
    w.click(w.$('[data-role="confirm-question"]'));
    assert.deepEqual(w.commands, [{ name: 'give_order', arguments: { kind: 'RELEASE', subject: '2a' } }], 'Confirm sends give_order RELEASE for 2a once');
  } finally { w.dispose(); }
});

test('(9) the guard accepts a binding with all four fields and one with none; refuses ships as text, a passed as text, and checksEntered -1', () => {
  assert.equal(isProjectSnapshot(snap(FRAME5)), true, 'a binding with the four fields passes the guard');
  assert.equal(isProjectSnapshot(snap({ sprint: '28i', stage: '2a' })), true, 'a binding with none of them passes the guard');
  assert.equal(isProjectSnapshot(snap({ ...FRAME5, ships: '2b_1' })), false, 'ships as the text "2b_1" is refused');
  assert.equal(isProjectSnapshot(snap({ ...FRAME5, checkpoints: [{ stage: '2b_1', checkpoint: 'checkpoint 1', passed: 'true' }] })), false, 'a checkpoint whose passed is the text "true" is refused');
  assert.equal(isProjectSnapshot(snap({ ...FRAME5, checksEntered: -1 })), false, 'checksEntered -1 is refused');
});

test('(10) the release question text holds neither "checks passed" nor "findings closed"', async () => {
  const v = await drawWith(snap(FRAME5));
  try {
    askFromReleaseRow(v);
    const box = v.$('[data-role="question-text"]').parentElement;
    assert.ok(!/checks passed/.test(box.textContent), 'the question says no "checks passed"');
    assert.ok(!/findings closed/.test(box.textContent), 'the question says no "findings closed"');
    assert.ok(/30 of 34 steps passed/.test(box.textContent), 'the question says "30 of 34 steps passed"');
  } finally { v.dispose(); }
});
