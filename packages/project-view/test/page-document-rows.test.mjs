// T6b (R1.2-3): the sprint's document rows are drawn straight under the sprint, with their audit state as one span; each row has a ⋯ menu
// that holds Sign off… (when a signOff row waits for it) and Open the document (when the row has a document).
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
const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); },
    contextMenu: async (el) => { await act(async () => { el.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const SIGN_OFF_TITLE = 'Records your sign-off of the document as it stands, with the time and its exact version. Asks once more before it does.';

// marked-two (sprint 28j) with its document steps replaced: BRAINSTORM, SPEC (with an audit that names a file and an against text), AUDIT,
// SIGN_OFF, DESIGN (no document yet) and PLAN.
function withSteps(waiting = []) {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  sprint.documentSteps = [
    { documentStep: 'BRAINSTORM', state: 'DONE', document: '/p/brainstorm.md', documentMissing: false },
    { documentStep: 'SPEC', state: 'DONE', document: '/p/spec.md', documentMissing: false, lock: null,
      audit: { state: 'missing', text: 'not audited', against: '/p/brainstorm.md', file: '/p/audit-spec.md', hireId: null, overridable: true, round: null } },
    { documentStep: 'AUDIT', state: 'NOT_STARTED', document: '', documentMissing: false },
    { documentStep: 'SIGN_OFF', state: 'NOT_STARTED', document: '', documentMissing: false },
    { documentStep: 'DESIGN', state: 'NOT_STARTED', document: '', documentMissing: false },
    { documentStep: 'PLAN', state: 'DONE', document: '/p/plan.md', documentMissing: false },
  ];
  snapshot.waitingForYou = waiting;
  return { snapshot, name: sprint.name };
}

const rowOf = (v, step) => v.$(`[data-role="phase"][data-phase="${step}"]`);

test('the four document rows are drawn visible under the sprint, and no fold, unaudited count, audit list or old control is drawn', async () => {
  const { snapshot } = withSteps();
  const v = await drawWith(snapshot);
  try {
    const drawn = v.$$('[data-role="phase"]').map(li => li.dataset.phase);
    assert.deepEqual(drawn, ['BRAINSTORM', 'SPEC', 'DESIGN', 'PLAN'], 'the four document rows are drawn in the engine order');
    const list = v.$('[data-role="phases"]');
    assert.ok(list, 'the document list is drawn');
    assert.equal(list.hidden, false, 'the document list is visible without a click');
    assert.ok(v.$('[data-role="fold-documents"]') === null, 'no Documents fold is drawn');
    assert.ok(v.$('[data-role="documents-unaudited"]') === null, 'no unaudited count is drawn');
    assert.ok(v.$('[data-role="audits"]') === null, 'no audit list is drawn');
    assert.ok(v.$('[data-role="add-audit-from-file"]') === null, 'no Add audit from file button is drawn');
    assert.ok(v.$('[data-role="open-doc"]') === null, 'no plain Open button is drawn');
    assert.ok(v.$('[data-role="sign-off"]') === null, 'no plain Sign off button is drawn');
  } finally { v.dispose(); }
});

test('a row whose step has an audit draws one phase-audit span with the audit text and no against text and no file button', async () => {
  const { snapshot } = withSteps();
  const v = await drawWith(snapshot);
  try {
    const spans = v.$$('[data-role="phase"][data-phase="SPEC"] [data-role="phase-audit"]');
    assert.equal(spans.length, 1, 'the SPEC row draws one phase-audit span');
    assert.equal(spans[0].textContent, 'not audited', 'the span holds only the audit text');
    assert.ok(v.$('[data-role="phase-audit-against"]') === null, 'no against text is drawn');
    assert.ok(v.$('[data-role="audit-file"]') === null, 'no audit file button is drawn');
  } finally { v.dispose(); }
});

test('every drawn document row has a ⋯ button, and a right click on a row opens exactly one document menu', async () => {
  const { snapshot } = withSteps();
  const v = await drawWith(snapshot);
  try {
    for (const step of ['BRAINSTORM', 'SPEC', 'PLAN']) {
      assert.ok(rowOf(v, step).querySelector('[data-role="document-more"]'), `the ${step} row holds a ⋯ button`);
    }
    await v.contextMenu(rowOf(v, 'BRAINSTORM'));
    assert.equal(v.$$('[data-role="document-menu"]').length, 1, 'the right click opens exactly one document menu');
  } finally { v.dispose(); }
});

test('the spec row menu holds Open the document with its title and sends the document path; the brainstorm row says the brainstorm sentence', async () => {
  const { snapshot } = withSteps();
  const opened = [];
  const v = await drawWith(snapshot, { onOpen: (path) => opened.push(path) });
  try {
    await v.contextMenu(rowOf(v, 'SPEC'));
    const entry = rowOf(v, 'SPEC').querySelector('[data-role="doc-open-entry"]');
    assert.ok(entry, 'the spec menu holds the open entry');
    assert.equal(entry.title, 'Opens the sprint document in the editor.');
    await v.click(entry);
    assert.deepEqual(opened, ['/p/spec.md'], 'the click sends the spec document path');
    await v.contextMenu(rowOf(v, 'BRAINSTORM'));
    const brainstorm = rowOf(v, 'BRAINSTORM').querySelector('[data-role="doc-open-entry"]');
    assert.ok(brainstorm, 'the brainstorm menu holds the open entry');
    assert.equal(brainstorm.title, 'Opens the brainstorm document of this sprint in the editor.');
  } finally { v.dispose(); }
});

test('with a signOff row for the spec the spec menu holds Sign off…, its click asks in the row and Confirm sends sign_off once; without that row there is no sign-off entry', async () => {
  const { snapshot, name } = withSteps([{ kind: 'signOff', sprint: '28j', documentStep: 'SPEC' }]);
  const commands = [];
  const v = await drawWith(snapshot, { onCommand: (c) => commands.push(c) });
  try {
    await v.contextMenu(rowOf(v, 'SPEC'));
    const entry = rowOf(v, 'SPEC').querySelector('[data-role="doc-sign-off-entry"]');
    assert.ok(entry, 'the spec menu holds the sign-off entry');
    assert.equal(entry.textContent, 'Sign off…');
    assert.equal(entry.title, SIGN_OFF_TITLE);
    await v.click(entry);
    assert.equal(v.$('[data-role="question-text"]').textContent, `Sign off the spec of ${name}?`, 'the question is asked');
    assert.deepEqual(commands, [], 'the click sends nothing');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(commands, [{ name: 'sign_off', arguments: { sprint: '28j', documentStep: 'SPEC' } }]);
  } finally { v.dispose(); }

  const none = withSteps();
  const w = await drawWith(none.snapshot);
  try {
    await w.contextMenu(rowOf(w, 'SPEC'));
    assert.ok(rowOf(w, 'SPEC').querySelector('[data-role="doc-sign-off-entry"]') === null, 'no waiting sign-off, no sign-off entry');
  } finally { w.dispose(); }
});

test('a row whose document is empty draws no menu and holds no open entry', async () => {
  const { snapshot } = withSteps();
  const v = await drawWith(snapshot);
  try {
    await v.contextMenu(rowOf(v, 'DESIGN'));
    assert.equal(v.$$('[data-role="document-menu"]').length, 0, 'the DESIGN row, with an empty document, draws no menu');
    assert.ok(rowOf(v, 'DESIGN').querySelector('[data-role="doc-open-entry"]') === null, 'the empty DESIGN row holds no open entry');
  } finally { v.dispose(); }
});
