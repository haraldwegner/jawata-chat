// The header line of the project page, one test per state: each asserts the exact text of [data-role="header-line"] and its button.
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

/** The empty record with its header fields replaced: the plans folder, the push state and the file note when given. */
const withHeader = (plansFolder, pushState, fileNote = 'none', fileState = 'the record is kept in the plans folder') => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = plansFolder;
  if (pushState !== undefined) { snapshot.pushState = pushState; }
  snapshot.fileNote = fileNote;
  snapshot.fileState = fileState;
  return snapshot;
};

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
const FOLDER = '/home/me/jawata-plans';
const AT = new Date(2026, 11, 13, 14, 2).toISOString();

test('header: a record saved and pushed with a named folder draws an empty header line', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'pushed', reason: '', commit: 'abc123', at: AT }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '');
  } finally { v.dispose(); }
});

test('header: pushing draws an empty header line', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'pushing', reason: '', commit: 'abc123' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '');
  } finally { v.dispose(); }
});

test('header: fileNote none with an unknown push state draws an empty header line', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '');
  } finally { v.dispose(); }
});

test('header: a null plans folder reads No plans folder yet and draws no header menu when a chooser is given', async () => {
  const v = await drawWith(withHeader(null, { state: 'not published', reason: '', commit: '' }), { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ No plans folder yet');
    assert.equal(v.$('[data-role="header-more"]'), null, 'the header draws no menu');
    assert.equal(v.$('[data-role="change-plans-folder"]'), null, 'the change entry is gone from the header');
  } finally { v.dispose(); }
});

test('header: committed, push refused reads the first reason line and draws a Try again button', async () => {
  const reason = 'fatal: unable to access the remote: connection refused\nsecond line';
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason, commit: 'abc123', retry: true }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ Saved, not pushed: fatal: unable to access the remote: connection refused');
    const retry = v.$$('button').filter(b => b.textContent === 'Try again');
    assert.equal(retry.length, 1, 'a refused push draws one Try again button');
  } finally { v.dispose(); }
});

test('header: the refused push keeps its Try again button and no button of that page reads Read again', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: 'x', commit: 'abc123', retry: true }));
  try {
    assert.equal(v.$$('button').filter(b => b.textContent === 'Try again').length, 1, 'the refused push draws one Try again button');
    assert.equal(v.$$('button').filter(b => b.textContent === 'Read again').length, 0, 'no Read again button on the refused push');
  } finally { v.dispose(); }
});

test('header: a refused push whose retry is false draws no Try again button (the button is not drawn from the state word)', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: 'x', commit: 'abc123', retry: false }));
  try {
    assert.equal(v.$$('button').filter(b => b.textContent === 'Try again').length, 0);
  } finally { v.dispose(); }
});

test('header: retry true with the state not published draws exactly one Try again button (drawn from the boolean alone)', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '', retry: true }));
  try {
    assert.equal(v.$$('button').filter(b => b.textContent === 'Try again').length, 1);
  } finally { v.dispose(); }
});

test('header: a one-line reason longer than 60 characters is cut at 60 with an ellipsis', async () => {
  const long = Array.from({ length: 90 }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
  assert.equal(long.length, 90, 'the reason is 90 characters');
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: long, commit: 'abc123' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, `⚠ Saved, not pushed: ${long.slice(0, 60)}…`);
  } finally { v.dispose(); }
});

test('header: Try again sends retry_push once and nothing else', async () => {
  const commands = [];
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: 'x', commit: 'abc123', retry: true }),
    { onCommand: (c) => { commands.push(c); } });
  try {
    await act(async () => { v.$$('button').find(b => b.textContent === 'Try again').click(); });
    assert.deepEqual(commands, [{ name: 'retry_push' }]);
  } finally { v.dispose(); }
});

test('header: unreadable draws the third line with the engine sentence beside it and no header menu and no Open the workflow file entry (changed while running)', async () => {
  await checkUnreadable('S-changed');
});

test('header: unreadable draws the third line with the engine sentence beside it and no header menu and no Open the workflow file entry (not readable at start)', async () => {
  await checkUnreadable('S-start');
});

test('header: unreadable draws the third line with the engine sentence beside it and no header menu and no Open the workflow file entry (written by a newer jawata)', async () => {
  await checkUnreadable('S-newer');
});

async function checkUnreadable(sentence) {
  const opened = [];
  const commands = [];
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '' }, 'unreadable', sentence),
    { onOpen: (p) => { opened.push(p); }, onCommand: (c) => { commands.push(c); } });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ The record file was changed outside jawata and cannot be read');
    assert.equal(v.$('[data-role="header-sentence"]').textContent, sentence);
    assert.equal(v.$('[data-role="header-button"]'), null, 'the header draws no Open the file button');
    assert.equal(v.$('[data-role="header-more"]'), null, 'the header draws no menu');
    assert.equal(v.$('[data-role="open-workflow-file"]'), null, 'the Open the workflow file entry is gone from the header');
    assert.deepEqual(opened, []);
    assert.deepEqual(commands, []);
  } finally { v.dispose(); }
}

test('header: fileNote none with a fileState naming an unreadable record draws no unreadable line (the words of a sentence choose nothing)', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'pushed', reason: '', commit: 'abc123', at: AT }, 'none', 'the record file cannot be read'));
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '');
    assert.equal(v.$('[data-role="header-sentence"]'), null);
  } finally { v.dispose(); }
});

test('header: unreadable with no plans folder draws the unreadable line first and no Open the file button', async () => {
  const v = await drawWith(withHeader(null, { state: 'not published', reason: '', commit: '' }, 'unreadable', 'S-start'), { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ The record file was changed outside jawata and cannot be read');
    assert.equal(v.$('[data-role="header-button"]'), null);
  } finally { v.dispose(); }
});

test('header: the header draws no menu and no change-plans-folder entry, with a chooser given', async () => {
  const v = await drawWith(withHeader(null, { state: 'not published', reason: '', commit: '' }), { onChoosePlansFolder: chooser });
  try {
    assert.equal(v.$('[data-role="header-more"]'), null, 'the header draws no menu');
    assert.equal(v.$('[data-role="change-plans-folder"]'), null, 'the change entry is gone from the header');
  } finally { v.dispose(); }
});

test('header: the Try again button carries its mouseover', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'committed, push refused', reason: 'x', commit: 'abc123', retry: true }));
  try {
    assert.equal(v.$('[data-role="header-button"]').getAttribute('title'), 'Pushes the saved record again. It changes nothing else.');
  } finally { v.dispose(); }
});

test('header: the header draws no menu and no Open the workflow file entry', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '' }, 'unreadable', 'S-start'));
  try {
    assert.equal(v.$('[data-role="header-more"]'), null, 'the header draws no menu');
    assert.equal(v.$('[data-role="open-workflow-file"]'), null, 'the Open the workflow file entry is gone from the header');
  } finally { v.dispose(); }
});

test('header: the header line carries no mouseover', async () => {
  const v = await drawWith(withHeader(FOLDER, { state: 'not published', reason: '', commit: '' }));
  try {
    assert.equal(v.$('[data-role="header-line"]').hasAttribute('title'), false);
  } finally { v.dispose(); }
});
