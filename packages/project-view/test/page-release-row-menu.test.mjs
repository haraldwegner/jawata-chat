// M21 (R1.2-3): the release progress row has a menu of its own: Release…, No release here, and the plan.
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

const BASE = fixture('stages-28h-bugfixes.json');
const SIGN_STEP = BASE.sprints[0].documentSteps[0];
const RELEASE_TITLE = 'Your release word for R2a. It asks once more before it does anything; then the word is recorded with the time and the exact commits, and jawata releases.';
const NO_TITLE = '2a gets no release of its own: R2a goes, and the work ships with the next release in the plan.';
const OPEN_TITLE = 'Opens the plan at this release.';
const BOUND = { sprint: '28i', stage: '2a' };
const RELEASE_ROWS = [{ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, stages: ['2a'] }];
const DELIVERABLE_ROWS = [{ row: 'deliverable', name: 'Deliverables', passed: 0, total: 1, percent: 0, stages: [] }];

// A snapshot of one open sprint 28i with stage 2a: the given release binding, progress rows, and PLAN document path.
function snap({ binds = null, rows = RELEASE_ROWS, plan = '' } = {}) {
  const sprint = BASE.sprints[0];
  const stage = { ...sprint.stages[0], id: '2a', order: 1 };
  const planStep = { ...SIGN_STEP, documentStep: 'PLAN', document: plan };
  return {
    ...BASE,
    closed: [],
    releaseWordBindsTo: binds,
    waitingForYou: [],
    sprints: [{ ...sprint, name: '28i', standing: 'open', documentSteps: [SIGN_STEP, planStep], stages: [stage], progress: rows }],
  };
}

async function drawWith(snapshot) {
  const commands = [];
  const opened = [];
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand(c) { commands.push(c); }, onOpen(p) { opened.push(p); } }));
  });
  return {
    commands,
    opened,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: (el) => { act(() => { el.click(); }); },
    rightClick: (el) => { act(() => { el.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const releaseLi = (v) => v.$('[data-role="progress-row"][data-row="release"]');

test('(1) the release progress row holds one release-more, and a click opens exactly one release-menu in it', async () => {
  const v = await drawWith(snap({ binds: BOUND }));
  try {
    const more = releaseLi(v).querySelectorAll('[data-role="release-more"]');
    assert.equal(more.length, 1, 'the release row holds one release-more button');
    v.click(more[0]);
    assert.equal(releaseLi(v).querySelectorAll('[data-role="release-menu"]').length, 1, 'a click opens one release-menu inside the release row');
  } finally { v.dispose(); }
});

test('(1b) a right click on the release row opens its release-menu', async () => {
  const v = await drawWith(snap({ binds: BOUND }));
  try {
    v.rightClick(releaseLi(v));
    assert.equal(releaseLi(v).querySelectorAll('[data-role="release-menu"]').length, 1, 'a right click opens the release-menu inside the release row');
  } finally { v.dispose(); }
});

test('(1c) a deliverable row holds no release-more', async () => {
  const v = await drawWith(snap({ rows: DELIVERABLE_ROWS }));
  try {
    const li = v.$('[data-role="progress-row"][data-row="deliverable"]');
    assert.ok(li, 'the snapshot draws the deliverable progress row');
    assert.ok(li.querySelector('[data-role="release-more"]') === null, 'the deliverable row holds no release-more');
  } finally { v.dispose(); }
});

test('(2) with the release word bound to 2a, the menu holds Release… with its title, and it asks Release R2a now? inside the row', async () => {
  const v = await drawWith(snap({ binds: BOUND }));
  try {
    v.click(releaseLi(v).querySelector('[data-role="release-more"]'));
    const entry = v.$('[data-role="release-row-release-entry"]');
    assert.ok(entry, 'the menu holds the release-row-release-entry');
    assert.equal(entry.textContent, 'Release…', 'the entry reads "Release…"');
    assert.equal(entry.getAttribute('title'), RELEASE_TITLE, 'the entry carries the release title');
    v.click(entry);
    const q = releaseLi(v).querySelector('[data-role="question"]');
    assert.ok(q, 'the question is drawn inside the release row');
    assert.equal(q.querySelector('[data-role="question-text"]').textContent, 'Release R2a now?', 'the question reads "Release 28i 2a?"');
    v.click(q.querySelector('[data-role="confirm-question"]'));
    assert.deepEqual(v.commands, [{ name: 'give_order', arguments: { kind: 'RELEASE', subject: '2a' } }], 'Confirm sends give_order RELEASE for 2a once');
  } finally { v.dispose(); }
});

test('(2b) Cancel on the release question sends nothing', async () => {
  const v = await drawWith(snap({ binds: BOUND }));
  try {
    v.click(releaseLi(v).querySelector('[data-role="release-more"]'));
    v.click(v.$('[data-role="release-row-release-entry"]'));
    v.click(releaseLi(v).querySelector('[data-role="cancel-question"]'));
    assert.equal(v.commands.length, 0, 'Cancel sends no command');
  } finally { v.dispose(); }
});

test('(3) with the release word bound to 2a, the menu holds No release here, and a click sends release_no once and closes the menu', async () => {
  const v = await drawWith(snap({ binds: BOUND }));
  try {
    v.click(releaseLi(v).querySelector('[data-role="release-more"]'));
    const entry = v.$('[data-role="release-row-no-entry"]');
    assert.ok(entry, 'the menu holds the release-row-no-entry');
    assert.equal(entry.textContent, 'No release here', 'the entry reads "No release here"');
    assert.equal(entry.getAttribute('title'), NO_TITLE, 'the entry carries the no-release title');
    v.click(entry);
    assert.deepEqual(v.commands, [{ name: 'release_no', arguments: { sprint: '28i', stage: '2a' } }], 'a click sends release_no for 28i 2a once');
    assert.ok(v.$('[data-role="release-menu"]') === null, 'the click closes the release-menu');
  } finally { v.dispose(); }
});

test('(4) with no release word bound, or bound to a stage the row does not hold, the menu holds neither entry', async () => {
  const none = await drawWith(snap({ binds: null }));
  try {
    assert.ok(releaseLi(none).querySelector('[data-role="release-more"]') === null, 'no release-more is drawn when the menu would hold no entry');
    assert.ok(none.$('[data-role="release-row-release-entry"]') === null, 'no Release… entry without a bound stage');
    assert.ok(none.$('[data-role="release-row-no-entry"]') === null, 'no No release here entry without a bound stage');
  } finally { none.dispose(); }
  const other = await drawWith(snap({ binds: { sprint: '28i', stage: '2b' } }));
  try {
    assert.ok(releaseLi(other).querySelector('[data-role="release-more"]') === null, 'no release-more is drawn when the bound stage is not in the row');
    assert.ok(other.$('[data-role="release-row-release-entry"]') === null, 'no Release… entry when the bound stage is not in the row');
    assert.ok(other.$('[data-role="release-row-no-entry"]') === null, 'no No release here entry when the bound stage is not in the row');
  } finally { other.dispose(); }
});

test('(5) with a PLAN document path, the menu holds Open the release in the plan and a click opens that path once', async () => {
  const P = '/tmp/28i/28i-plan.md';
  const v = await drawWith(snap({ plan: P }));
  try {
    v.click(releaseLi(v).querySelector('[data-role="release-more"]'));
    const entry = v.$('[data-role="release-row-open-entry"]');
    assert.ok(entry, 'the menu holds the release-row-open-entry');
    assert.equal(entry.textContent, 'Open the release in the plan', 'the entry reads "Open the release in the plan"');
    assert.equal(entry.getAttribute('title'), OPEN_TITLE, 'the entry carries the plan title');
    v.click(entry);
    assert.deepEqual(v.opened, [P], 'a click opens the PLAN document path once');
  } finally { v.dispose(); }
});

test('(5b) with an empty PLAN document there is no open-in-the-plan entry', async () => {
  const v = await drawWith(snap({ plan: '' }));
  try {
    assert.ok(releaseLi(v).querySelector('[data-role="release-more"]') === null, 'no release-more is drawn without a PLAN document, since its menu would be empty');
    assert.ok(v.$('[data-role="release-row-open-entry"]') === null, 'no open entry without a PLAN document');
  } finally { v.dispose(); }
});

test('(6) a right click on a stage row inside the release row opens that stage menu and not the release menu', async () => {
  const v = await drawWith(snap({ binds: BOUND }));
  try {
    const stageRow = v.$('[data-role="stages-list"] [data-role="stage-row"][data-stage-id="2a"]');
    assert.ok(stageRow, 'the stages-list draws stage 2a (a release row holds no stage row, T2b)');
    v.rightClick(stageRow);
    assert.equal(v.$$('[data-role="stage-menu"]').length, 1, 'the stage menu opens');
    assert.ok(v.$('[data-role="release-menu"]') === null, 'the release menu does not open');
  } finally { v.dispose(); }
});
