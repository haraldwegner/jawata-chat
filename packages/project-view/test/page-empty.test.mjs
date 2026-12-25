// The empty page by Decision 2: its buttons and its one hint line, drawn through ProjectView on the engine's fixtures.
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

/** Draws the page with the given props; the caller disposes it. */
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

const chooser = async () => null;
const buttonTexts = (v) => v.$$('button').map(b => b.textContent);

test('empty page with no plans folder and a chooser draws the header ⋯, the set-up button and the two start buttons', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = null;
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.deepEqual(new Set(buttonTexts(v)), new Set(['⋯', 'Set up this project → chat', 'New start-up document → chat']));
    assert.equal(buttonTexts(v).length, 3);
  } finally { v.dispose(); }
});

test('empty page with a named plans folder and a chooser draws the header ⋯, the set-up button and the two start buttons', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = '/home/me/jawata-plans';
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    assert.deepEqual(buttonTexts(v), ['⋯', 'Set up this project → chat', 'New start-up document → chat', 'Change…']);
  } finally { v.dispose(); }
});

test('empty page holds no hint paragraph', async () => {
  const v = await drawWith(fixture('empty.json'));
  try {
    assert.ok(v.$('[data-role="empty-hint"]') === null, 'no empty-hint is drawn');
  } finally { v.dispose(); }
});

test('the empty page reads "This workspace has no project plan yet.", holds no Import existing sprints… button, and draws the start-up line under New start-up document → chat', async () => {
  const v = await drawWith(fixture('empty.json'));
  try {
    const block = v.$('[data-role="empty-start"]');
    assert.ok(block.textContent.includes('This workspace has no project plan yet.'), `the sentence is drawn, got: ${block.textContent}`);
    assert.ok(!block.textContent.includes('No sprints yet.'), 'the old sentence is gone');
    assert.equal(v.$('[data-role="import-existing"]'), null, 'no import-existing button on the empty page');
    const start = v.$('[data-role="new-startup-document"]');
    assert.equal(start.textContent, 'New start-up document → chat', 'the start-up button says its arrow');
    assert.equal(v.$('[data-role="startup-says"]')?.textContent, 'The first description of what you want; it is cut into sprints later.', 'the start-up line is drawn under the button');
  } finally { v.dispose(); }
});

test('the empty page draws the plans folder with its path from the snapshot and a Change… button beside the label', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = '/home/me/jawata-plans';
  const v = await drawWith(snapshot, { onChoosePlansFolder: chooser });
  try {
    const line = v.$('[data-role="plans-folder-line"]');
    assert.ok(line, 'the plans-folder line is drawn');
    assert.ok(line.textContent.includes('Plans folder'), `the label is drawn, got: ${line.textContent}`);
    assert.equal(v.$('[data-role="plans-folder-path"]')?.textContent, '/home/me/jawata-plans', 'the path is drawn under the label');
    assert.equal(v.$('[data-role="plans-folder-change"]')?.textContent, 'Change…', 'Change… is beside the label');
  } finally { v.dispose(); }
});

test('a page with sprints holds no empty-hint', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    assert.equal(v.$('[data-role="empty-hint"]'), null);
  } finally { v.dispose(); }
});
