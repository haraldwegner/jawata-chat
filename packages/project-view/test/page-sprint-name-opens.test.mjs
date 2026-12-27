// T4 (28i R1.2-7, ruling 41): the sprint name opens the sprint's spec document when the sprint has one. Its title says so,
// its click calls onOpen with the spec, and its cursor is a pointer; a sprint with no spec keeps the plain name.
// Same helpers as page-menu-sprint-opens.test.mjs; the fixture is the one of page-menu-groups.test.mjs.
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

/** One open sprint 28i; with a SPEC row when withSpec is true, and no document rows at all when it is false. */
function snap(withSpec) {
  const sprint = BASE.sprints[0];
  const documentSteps = withSpec ? [{ ...SIGN_STEP, documentStep: 'SPEC', document: '/plans/28i-spec.md' }] : [];
  return {
    ...BASE,
    closed: [],
    waitingForYou: [],
    sprints: [{ ...sprint, name: '28i', standing: 'open', documentSteps }],
  };
}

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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('with a spec document the sprint name\'s title reads "Sprint 28i. Click the name to open its document."', async () => {
  const v = await drawWith(snap(true));
  try {
    const name = v.$('[data-role="sprint-head"] h2 span');
    assert.ok(name, 'the sprint head draws the name');
    assert.equal(name.getAttribute('title'), 'Sprint 28i. Click the name to open its document.');
  } finally { v.dispose(); }
});

test('a click on the name of a sprint with a spec calls onOpen once with the spec document and no command', async () => {
  const opened = [];
  const commands = [];
  const v = await drawWith(snap(true), { onOpen: (doc) => opened.push(doc), onCommand: (c) => commands.push(c) });
  try {
    const name = v.$('[data-role="sprint-head"] h2 span');
    assert.ok(name, 'the sprint head draws the name');
    await act(async () => { name.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    assert.deepEqual(opened, ['/plans/28i-spec.md'], 'onOpen is called once with the spec document');
    assert.deepEqual(commands, [], 'no command is sent');
  } finally { v.dispose(); }
});

test('a sprint with no spec keeps the plain name as its title, and a click on it calls onOpen zero times', async () => {
  const opened = [];
  const v = await drawWith(snap(false), { onOpen: (doc) => opened.push(doc) });
  try {
    const name = v.$('[data-role="sprint-head"] h2 span');
    assert.ok(name, 'the sprint head draws the name');
    assert.equal(name.getAttribute('title'), '28i', 'the title is the plain sprint name');
    await act(async () => { name.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    assert.equal(opened.length, 0, 'onOpen is not called');
  } finally { v.dispose(); }
});

test('the name of a sprint with a spec draws a pointer cursor, and the name of one without does not', async () => {
  const withSpec = await drawWith(snap(true));
  let withCursor;
  try {
    withCursor = withSpec.$('[data-role="sprint-head"] h2 span').style.cursor;
  } finally { withSpec.dispose(); }
  const without = await drawWith(snap(false));
  try {
    assert.equal(withCursor, 'pointer', 'the name with a spec is a pointer');
    assert.notEqual(without.$('[data-role="sprint-head"] h2 span').style.cursor, 'pointer', 'the name without a spec is not a pointer');
  } finally { without.dispose(); }
});
