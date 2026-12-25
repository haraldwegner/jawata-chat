// T4b (R1.2-3 round 4): the page draws no header ⋯ and no header menu; a right click on the header opens no menu.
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
const FOLDER = '/home/me/jawata-plans';
const NO_FOLDER = 'no folder /p/plans: a plans folder is a folder that exists';
const chooser = async () => null;

const snapshotWith = (plansFolder) => {
  const snapshot = structuredClone(fixture('empty.json'));
  snapshot.plansFolder = plansFolder;
  snapshot.pushState = { state: 'not published', reason: '', commit: '', retry: false };
  snapshot.fileNote = 'none';
  snapshot.fileState = 'the record is kept in the plans folder';
  return snapshot;
};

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
    all: (selector) => container.querySelectorAll(selector),
    rerender: async (nextProps) => {
      await act(async () => {
        root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...nextProps }));
      });
    },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const FOLDER_ROLES = ['header-more', 'header-menu', 'open-plans-folder', 'change-plans-folder', 'open-workflow-file'];

test('T4b: the page holds no header ⋯, no header menu and none of the three folder entries', async () => {
  const v = await drawWith(snapshotWith(FOLDER), { onChoosePlansFolder: chooser });
  try {
    for (const role of FOLDER_ROLES) {
      assert.equal(v.all(`[data-role="${role}"]`).length, 0, `the page draws no element with data-role ${role}`);
    }
  } finally { v.dispose(); }
});

test('T4b: a right click on the header opens no menu', async () => {
  const v = await drawWith(snapshotWith(FOLDER), { onChoosePlansFolder: chooser });
  try {
    const header = v.$('[data-role="header"]');
    assert.ok(header, 'the page draws the header row (data-role header)');
    await act(async () => { header.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    assert.equal(v.all('[data-role$="-menu"]').length, 0, 'after the right click no element whose data-role ends with -menu is drawn');
  } finally { v.dispose(); }
});

test('T4b: the header line is still drawn with its text', async () => {
  const v = await drawWith(snapshotWith(FOLDER), { onChoosePlansFolder: chooser });
  try {
    const line = v.$('[data-role="header-line"]');
    assert.ok(line, 'the header line is drawn');
    assert.ok(v.$('[data-role="header"]').contains(line), 'the header line sits in the header row');
  } finally { v.dispose(); }
});

test('T4b: a refusal the editor reports, not waiting for a start, is still drawn on the header', async () => {
  const v = await drawWith(snapshotWith(FOLDER), { onChoosePlansFolder: chooser });
  try {
    await v.rerender({ onChoosePlansFolder: chooser, toldPlansFolder: { path: '/p/plans', refusal: NO_FOLDER } });
    const span = v.$('[data-role="plans-folder-refused"]');
    assert.ok(span, 'the refused span is drawn');
    assert.equal(span.textContent, `Plans folder not changed: ${NO_FOLDER}`);
  } finally { v.dispose(); }
});

test('T4b: the empty state with a plans folder named still draws the change button', async () => {
  const v = await drawWith(snapshotWith(FOLDER), { onChoosePlansFolder: chooser });
  try {
    assert.ok(v.$('[data-role="plans-folder-change"]'), 'the plans-folder-change button is drawn');
  } finally { v.dispose(); }
});
