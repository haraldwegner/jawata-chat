// T6d1 (R1.2-3): the Waiting for you list starts folded behind a counted button, opens on a click, and a click on a waiting row goes to the row it is about.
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

// The base snapshot: one open sprint 28i with one stage 2a in a folded release progress row, and the waiting rows the test gives.
const BASE = fixture('stages-28h-bugfixes.json');
const STEP = BASE.sprints[0].documentSteps[0].documentStep;
function withWaiting(rows) {
  const sprint = BASE.sprints[0];
  const stage = { ...sprint.stages[0], id: '2a' };
  return {
    ...BASE,
    closed: [],
    waitingForYou: rows,
    sprints: [{
      ...sprint,
      name: '28i',
      standing: 'open',
      stages: [stage],
      progress: [{ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, stages: ['2a'] }],
    }],
  };
}

const signOffRow = { kind: 'signOff', sprint: '28i', documentStep: STEP };
const approveRow = { kind: 'approvePlan', sprint: '28i' };
const releaseRow = { kind: 'release', sprint: '28i', stage: '2a' };
const stopperRow = {
  kind: 'showstopper', sprint: '28i', id: 's1', stage: '2a', documentStep: null, rounds: 2,
  requirement: 'a requirement', watch: '', said: 'said', noErrorFound: false,
  choices: [{ index: 1, label: 'Pick A', means: 'means A' }],
};

async function drawWith(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('(1) three waiting rows draw one fold-waiting reading "▸ Waiting for you (3)" with its list hidden; a click opens it, a second click folds it', async () => {
  const v = await drawWith(withWaiting([signOffRow, approveRow, releaseRow]));
  try {
    const fold = v.$('[data-role="fold-waiting"]');
    assert.ok(fold, 'the page draws one fold-waiting button');
    assert.equal(fold.textContent, '▸ Waiting for you (3)', 'it reads the folded arrow and the count');
    assert.equal(fold.getAttribute('aria-expanded'), 'false', 'it is not expanded');
    assert.equal(v.$('[data-role="waiting"] ul').hidden, true, 'the waiting list starts hidden');
    await v.click(v.$('[data-role="fold-waiting"]'));
    assert.equal(v.$('[data-role="fold-waiting"]').textContent, '▾ Waiting for you (3)', 'an open list reads the open arrow');
    assert.equal(v.$('[data-role="waiting"] ul').hidden, false, 'the click opens the list');
    await v.click(v.$('[data-role="fold-waiting"]'));
    assert.equal(v.$('[data-role="fold-waiting"]').textContent, '▸ Waiting for you (3)', 'a second click folds it again');
    assert.equal(v.$('[data-role="waiting"] ul').hidden, true, 'the list is hidden again');
  } finally { v.dispose(); }
});

test('(2) with no waiting rows no waiting section is drawn', async () => {
  const v = await drawWith(withWaiting([]));
  try {
    assert.ok(v.$('[data-role="waiting"]') === null, 'no waiting section is drawn');
    assert.ok(v.$('[data-role="fold-waiting"]') === null, 'no fold-waiting button is drawn');
  } finally { v.dispose(); }
});

test('(3) a showstopper choice click while the list is folded shows its question in a list that is not hidden', async () => {
  const v = await drawWith(withWaiting([stopperRow]));
  try {
    assert.equal(v.$('[data-role="waiting"] ul').hidden, true, 'the list starts folded');
    await v.click(v.$('[data-role="showstopper-choice"]'));
    const question = v.$('[data-role="question"]');
    assert.ok(question, 'the choice opens its question');
    assert.equal(question.closest('ul').hidden, false, 'the list holding the question is not hidden');
  } finally { v.dispose(); }
});

test('(4a) a click on a signOff waiting row calls scrollIntoView once, on the sprint\'s document row for its step', async () => {
  const calls = [];
  const proto = window.Element.prototype;
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function () { calls.push(this); };
  const v = await drawWith(withWaiting([signOffRow, approveRow, releaseRow]));
  try {
    await v.click(v.$('[data-role="waiting-row"]'));
    assert.equal(calls.length, 1, 'scrollIntoView is called once');
    assert.ok(calls[0].getAttribute('data-role') === 'phase' && calls[0].getAttribute('data-phase') === STEP, 'it is called on the document row of the step');
  } finally {
    v.dispose();
    if (original === undefined) { delete proto.scrollIntoView; } else { proto.scrollIntoView = original; }
  }
});

test('(4b) a click on a release waiting row for stage 2a opens its folded progress row and calls scrollIntoView on the stage row 2a', async () => {
  const calls = [];
  const proto = window.Element.prototype;
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function () { calls.push(this); };
  const v = await drawWith(withWaiting([releaseRow]));
  try {
    const releaseRowEl = v.$('[data-role="progress-row"][data-row="release"]');
    assert.equal(releaseRowEl.querySelector('[data-role="row-stages"]') === null, true, 'the release row holds no row-stages list');
    await v.click(v.$('[data-role="waiting-row"]'));
    assert.equal(v.$('[data-role="stages-list"] [data-role="stage-row"][data-stage-id="2a"]') !== null, true, 'stage 2a is drawn in the stage list, not behind a fold');
    assert.equal(calls.length, 1, 'scrollIntoView is called once');
    assert.equal(calls[0].getAttribute('data-stage-id'), '2a', 'it is called on the stage row 2a');
  } finally {
    v.dispose();
    if (original === undefined) { delete proto.scrollIntoView; } else { proto.scrollIntoView = original; }
  }
});

test('(4c) a click on a showstopper choice button inside a waiting row does not call scrollIntoView', async () => {
  const calls = [];
  const proto = window.Element.prototype;
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function () { calls.push(this); };
  const v = await drawWith(withWaiting([stopperRow]));
  try {
    await v.click(v.$('[data-role="showstopper-choice"]'));
    assert.equal(calls.length, 0, 'the choice button click calls nothing');
  } finally {
    v.dispose();
    if (original === undefined) { delete proto.scrollIntoView; } else { proto.scrollIntoView = original; }
  }
});

test('(4d) a click on a release waiting row unfolds its folded sprint before it goes to stage row 2a', async () => {
  const calls = [];
  const proto = window.Element.prototype;
  const original = proto.scrollIntoView;
  proto.scrollIntoView = function () { calls.push(this); };
  const v = await drawWith(withWaiting([releaseRow]));
  try {
    await v.click(v.$('[data-role="fold-sprint"]'));
    assert.ok(v.$('[data-role="stage-row"][data-stage-id="2a"]') === null, 'the folded sprint draws no stage row');
    await v.click(v.$('[data-role="waiting-row"]'));
    assert.ok(v.$('[data-role="stage-row"][data-stage-id="2a"]') !== null, 'the click unfolds the sprint');
    assert.equal(calls.length, 1, 'scrollIntoView is called once');
    assert.equal(calls[0].getAttribute('data-stage-id'), '2a', 'it is called on the stage row 2a');
  } finally {
    v.dispose();
    if (original === undefined) { delete proto.scrollIntoView; } else { proto.scrollIntoView = original; }
  }
});
