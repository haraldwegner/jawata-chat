// The header line of the project page, one test per state: each asserts the exact text of [data-role="header-line"].
// Snapshots are built here from empty.json with the header fields changed; no fixture file is edited.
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

/** The empty record with its header fields replaced: the plans folder, and the push state when given. */
const withHeader = (plansFolder, pushState) => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = plansFolder;
  if (pushState !== undefined) { snapshot.pushState = pushState; }
  return snapshot;
};

/** Draws the page with the given props; the caller disposes it. */
async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onPrompt() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const noChooser = undefined;
const chooser = async () => null;
const FOLDER = '/home/me/jawata-plans';
const AT = new Date(2026, 11, 13, 14, 2).toISOString();

test('header state 1: a null plans folder reads the kept-on-this-machine line and draws Choose plans folder… when a chooser is given', async () => {
  const v = await drawWith(withHeader(null, { state: 'not published', reason: '', commit: '' }), { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ Plans are kept on this machine only.');
    assert.equal(v.$('[data-role="choose-plans-folder"]').textContent, 'Choose plans folder…');
  } finally { v.dispose(); }
});

test('header state 2: pushed with a time reads the folder name and the local HH:MM of pushState.at', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'pushed', reason: '', commit: 'abc123', at: AT }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, 'Plans: jawata-plans · saved and pushed 14:02');
  } finally { v.dispose(); }
});

test('header state 2: pushed without a time reads the folder name and no trailing time', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'pushed', reason: '', commit: 'abc123' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, 'Plans: jawata-plans · saved and pushed');
  } finally { v.dispose(); }
});

test('header state 3: committed, push refused reads the first reason line, uncut when 60 characters or fewer, and draws no Try again button', async () => {
  const reason = 'fatal: unable to access the remote: connection refused\nsecond line';
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason, commit: 'abc123' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ Saved, not pushed: fatal: unable to access the remote: connection refused');
    const retry = v.$$('button').filter(b => b.textContent === 'Try again');
    assert.equal(retry.length, 0, 'the engine has no retry command: no Try again button');
  } finally { v.dispose(); }
});

test('header state 3: a one-line reason longer than 60 characters reads its first 60 characters followed by …', async () => {
  const long = Array.from({ length: 90 }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
  assert.equal(long.length, 90, 'the reason is 90 characters');
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: long, commit: 'abc123' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, `⚠ Saved, not pushed: ${long.slice(0, 60)}…`);
  } finally { v.dispose(); }
});

test('header state 4: pushing reads the folder name and saved, pushing…', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'pushing', reason: '', commit: 'abc123' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, 'Plans: jawata-plans · saved, pushing…');
  } finally { v.dispose(); }
});

test('header state 5: not published with a folder reads the kept-on-this-machine line and draws no Choose plans folder… button', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '' }), { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ Plans are kept on this machine only.');
    assert.ok(v.$('[data-role="choose-plans-folder"]') === null, 'not published with a folder draws no Choose plans folder… button');
  } finally { v.dispose(); }
});

test('header state 6: the empty page reads No sprints yet. and draws the four start buttons in order', async () => {
  const v = await drawWith(fixture('empty.json'));
  try {
    const start = v.$('[data-role="empty-start"]');
    assert.equal(start.firstChild.textContent.trim(), 'No sprints yet.');
    const labels = v.$$('[data-role="empty-start"] button').map(b => b.textContent);
    assert.deepEqual(labels, ['Start a sprint', 'Import existing sprints…', 'Set up this project', 'New start-up document']);
  } finally { v.dispose(); }
});

test('header state 7: after Choose plans folder… resolves a path, the chosen line reads the folder name and used from the next start', async () => {
  const v = await drawWith(withHeader(null, { state: 'not published', reason: '', commit: '' }),
    { onChoosePlansFolder: async () => '/chosen/plans' });
  try {
    await act(async () => { v.$('[data-role="choose-plans-folder"]').click(); });
    assert.equal(v.$('[data-role="plans-folder-chosen"]').textContent, 'Plans folder chosen: plans · used from jawata\'s next start');
  } finally { v.dispose(); }
});
