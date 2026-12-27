// T5 (R1.2-3): the count of a plan's headings that are no stage is drawn beside its sprint, and beside a found sprint, with a mouseover that says they are no step.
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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** A copy of the fixture whose first sprint holds the key with the given value; undefined removes the key. */
function sprintWith(value) {
  const snap = fixture('marked-two.json');
  if (value === undefined) { delete snap.sprints[0].otherHeadings; } else { snap.sprints[0].otherHeadings = value; }
  return snap;
}

/** A copy of the import fixture whose first found sprint holds the key with the given value. */
function foundWith(value) {
  const snap = fixture('import-found.json');
  snap.notInTheRecordYet.sprints[0].otherHeadings = value;
  return snap;
}

test('T5: a sprint with otherHeadings 7 draws one other-headings element reading "7 other headings", titled as no stage', async () => {
  const v = await drawWith(sprintWith(7));
  try {
    const all = v.$$('[data-role="other-headings"]');
    assert.equal(all.length, 1, 'exactly one other-headings element');
    assert.equal(all[0].textContent, '7 other headings');
    assert.equal(all[0].getAttribute('title'), '7 headings of the plan are no stage. They are not steps, so no bar counts them.');
  } finally { v.dispose(); }
});

test('T5: a sprint with otherHeadings 1 reads "1 other heading"', async () => {
  const v = await drawWith(sprintWith(1));
  try {
    const el = v.$('[data-role="other-headings"]');
    assert.ok(el, 'the sprint draws the other-headings element');
    assert.equal(el.textContent, '1 other heading');
    assert.equal(el.getAttribute('title'), '1 heading of the plan is no stage. It is not a step, so no bar counts it.');
  } finally { v.dispose(); }
});

test('T5: a sprint with otherHeadings 0, and one with the key absent, draw no other-headings element', async () => {
  const zero = await drawWith(sprintWith(0));
  try {
    assert.ok(zero.$('[data-role="other-headings"]') === null, 'otherHeadings 0 draws nothing');
  } finally { zero.dispose(); }
  const absent = await drawWith(sprintWith(undefined));
  try {
    assert.ok(absent.$('[data-role="other-headings"]') === null, 'an absent otherHeadings draws nothing');
  } finally { absent.dispose(); }
});

test('T5: a found sprint with otherHeadings 5 draws one found-other-headings element reading "5 other headings"; one with 0 draws none', async () => {
  const v = await drawWith(foundWith(5));
  try {
    const el = v.$('[data-role="found-other-headings"]');
    assert.ok(el, 'the found sprint draws the element');
    assert.equal(v.$$('[data-role="found-other-headings"]').length, 1, 'exactly one');
    assert.equal(el.textContent, '5 other headings');
  } finally { v.dispose(); }
  const none = await drawWith(foundWith(0));
  try {
    assert.ok(none.$('[data-role="found-other-headings"]') === null, 'a found sprint with 0 draws none');
  } finally { none.dispose(); }
});

test('T5: the guard refuses a sprint whose otherHeadings is the text "seven" and accepts one whose otherHeadings is 7', () => {
  assert.equal(isProjectSnapshot(sprintWith('seven')), false, 'a text count is refused');
  assert.equal(isProjectSnapshot(sprintWith(7)), true, 'a whole count is accepted');
});

test('T5: a folded sprint hides its other-headings element', async () => {
  const v = await drawWith(sprintWith(7));
  try {
    assert.ok(v.$('[data-role="other-headings"]'), 'the element is drawn before the fold');
    const fold = v.$('[data-role="fold-sprint"]');
    assert.ok(fold, 'the sprint has a fold button');
    await act(async () => { fold.click(); });
    assert.ok(v.$('[data-role="other-headings"]') === null, 'the folded sprint draws no other-headings element');
  } finally { v.dispose(); }
});
