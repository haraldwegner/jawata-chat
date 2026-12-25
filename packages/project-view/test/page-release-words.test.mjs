// T2e (R1.2-3 round 2): the release row draws released, after <stage> or waits for you; the Waiting-for-you
// row names the release as the mock-up does ("<sprint> · R<stage>" and "release sign-off"); the release question
// reads "Release R<stage> now?", its Confirm button reads "Release" and sends the command once; Cancel sends nothing.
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

test('T2e: the release row draws its state word: waits for you while the release waits', async () => {
  const snap = fixture('release-waiting.json');
  const relRow = snap.sprints.find(s => s.progress.some(r => r.row === 'release')).progress.find(r => r.row === 'release');
  relRow.releaseState = 'waits for you';
  const v = await drawWith(snap);
  try {
    const row = v.$('[data-role="progress-row"][data-row="release"]');
    assert.ok(row, 'the release row is drawn');
    const state = row.querySelector('[data-role="release-state"]');
    assert.ok(state, 'the release row draws a state word');
    assert.equal(state.textContent, 'waits for you', 'the waiting release reads waits for you');
  } finally { v.dispose(); }
});

test('T2e: the Waiting-for-you release row names the release as "<sprint> · R<stage>" with the words release sign-off', async () => {
  const v = await drawWith(fixture('release-waiting.json'));
  try {
    const row = v.$('[data-role="waiting-row"]');
    assert.ok(row, 'the waiting list holds the release row');
    assert.match(row.textContent, / · R\S+/, 'the row names the release as sprint · R<stage>');
    assert.match(row.textContent, /release sign-off/, 'the row carries the words release sign-off');
    assert.doesNotMatch(row.textContent, /ready to release/, 'the old words are gone');
  } finally { v.dispose(); }
});

test('T2e: the release question reads Release R<stage> now?, its Release button sends the command once, and Cancel sends nothing', async () => {
  const sent = [];
  const v = await drawWith(fixture('release-waiting.json'), { onCommand: (c) => sent.push(c) });
  try {
    const row = v.$('[data-role="progress-row"][data-row="release"]');
    await act(async () => { row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const entry = v.$('[data-role="release-row-release-entry"]');
    assert.ok(entry, 'the release menu holds Release…');
    await act(async () => { entry.click(); });
    const text = v.$('[data-role="question-text"]').textContent;
    assert.match(text, /^Release R\S+ now\?$/, 'the question reads Release R<stage> now?');
    const cancel = v.$('[data-role="cancel-question"]');
    await act(async () => { cancel.click(); });
    assert.equal(sent.length, 0, 'Cancel sends nothing');

    // the first click closed the menu: reopen it for the second ask
    await act(async () => { row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    await act(async () => { v.$('[data-role="release-row-release-entry"]').click(); });
    const confirm = v.$('[data-role="confirm-question"]');
    assert.equal(confirm.textContent, 'Release', 'the confirming button reads Release');
    await act(async () => { confirm.click(); });
    assert.equal(sent.length, 1, 'Release sends the command once');
    assert.equal(sent[0].name, 'give_order', 'the command is give_order');
    assert.equal(sent[0].arguments.kind, 'RELEASE', 'of kind RELEASE');
  } finally { v.dispose(); }
});
