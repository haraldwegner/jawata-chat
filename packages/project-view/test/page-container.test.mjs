// The project page holds the snapshot: it reads on mount, reads once more after each change news (coalesced), and handles failure and mismatch.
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

const { ProjectPage } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const snapshot = fixture('stages-28h-bugfixes.json');

// A stub source: each snapshot() call is held until the test answers it; the stub counts the calls and the listeners.
function stubSource() {
  const state = { calls: 0, listeners: new Set(), pending: [], choosePlansFolderCalls: 0, chooseFileCalls: 0 };
  const source = {
    snapshot() {
      state.calls++;
      return new Promise((resolve, reject) => { state.pending.push({ resolve, reject }); });
    },
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command: async () => ({ ok: true }),
    open() {},
    choosePlansFolder: async () => { state.choosePlansFolderCalls++; return '/chosen/plans'; },
    chooseFile: async (title) => { state.chooseFileCalls++; return `/chosen/${title}.md`; },
  };
  const notify = () => { for (const listener of [...state.listeners]) { listener(); } };
  return { source, state, notify };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

async function answer(pending, value, reject = false) {
  await act(async () => { if (reject) { pending.reject(value); } else { pending.resolve(value); } });
}

test('mounting shows Reading the project, then the page of the snapshot once it resolves', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    assert.match(v.text(), /Reading the project/);
    await answer(state.pending[0], snapshot);
    assert.equal(v.$$('[data-role="stage-row"]').length, 14, 'the page of the fixture is drawn, with its 14 stage rows');
    assert.doesNotMatch(v.text(), /Reading the project/);
  } finally { v.unmount(); }
});

test('the page asks neither chooser on its own, on mount or after a change news', async () => {
  const { source, state, notify } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], snapshot);
    notify();
    await answer(state.pending[1], snapshot);
    assert.equal(state.calls, 2, 'the page read its snapshot after the news');
    assert.equal(state.choosePlansFolderCalls, 0, 'the page does not ask for the plans folder on its own');
    assert.equal(state.chooseFileCalls, 0, 'the page does not ask for a file on its own');
  } finally { v.unmount(); }
});

test('five change notifications during one pending read make exactly one more read after it', async () => {
  const { source, state, notify } = stubSource();
  const v = await mount(source);
  try {
    assert.equal(state.calls, 1, 'the mount asks once');
    for (let i = 0; i < 5; i++) { notify(); }
    await answer(state.pending[0], snapshot);
    assert.equal(state.calls, 2, 'the five notifications coalesce into one further read');
    await answer(state.pending[1], snapshot);
    assert.equal(state.calls, 2, 'no read follows once the coalesced one is answered');
  } finally { v.unmount(); }
});

test('a change notification after the read finished makes one read', async () => {
  const { source, state, notify } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], snapshot);
    notify();
    assert.equal(state.calls, 2, 'one notification after the read asks once more');
    await answer(state.pending[1], snapshot);
  } finally { v.unmount(); }
});

test('unmounting removes the listener, and an answer that arrives after it changes nothing and throws nothing', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  assert.equal(state.listeners.size, 1, 'the page listens while it is mounted');
  v.unmount();
  assert.equal(state.listeners.size, 0, 'the listener is removed on unmount');
  await answer(state.pending[0], snapshot);
  assert.equal(state.calls, 1, 'no read follows an answer that arrives after unmount');
});

const nullFolderSnapshot = () => ({ ...structuredClone(snapshot), plansFolder: null });

test('a source with the chooser draws the change entry of the header menu on a null plans folder, and a click reaches choosePlansFolder once', async () => {
  const { source, state } = stubSource();
  let asked = 0;
  source.choosePlansFolder = async () => { asked++; return null; };
  const v = await mount(source);
  try {
    await answer(state.pending[0], nullFolderSnapshot());
    await act(async () => { v.$('[data-role="header-more"]').click(); });
    const button = v.$('[data-role="change-plans-folder"]');
    assert.ok(button, 'the change entry is drawn in the header menu');
    await act(async () => { button.click(); });
    await act(async () => { v.$('[data-role="confirm-question"]').click(); });
    assert.equal(asked, 1, 'the source chooser is called once, after Confirm');
    assert.equal(state.calls, 1, 'the click reads no snapshot of its own');
  } finally { v.unmount(); }
});

test('a source without the chooser member draws no header menu on a null plans folder', async () => {
  const { source, state } = stubSource();
  delete source.choosePlansFolder;
  delete source.chooseFile;
  const v = await mount(source);
  try {
    await answer(state.pending[0], nullFolderSnapshot());
    assert.equal(v.$('[data-role="header-more"]'), null, 'no chooser and no folder: no header menu');
  } finally { v.unmount(); }
});

test('a rejected choosePlansFolder shows The plans folder could not be chosen with the message, and no chosen line', async () => {
  const { source, state } = stubSource();
  source.choosePlansFolder = () => Promise.reject(new Error('the dialog failed'));
  const v = await mount(source);
  try {
    await answer(state.pending[0], nullFolderSnapshot());
    await act(async () => { v.$('[data-role="header-more"]').click(); });
    await act(async () => { v.$('[data-role="change-plans-folder"]').click(); });
    await act(async () => { v.$('[data-role="confirm-question"]').click(); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    assert.match(v.text(), /The plans folder could not be chosen: the dialog failed/);
    assert.equal(v.$('[data-role="plans-folder-chosen"]'), null);
  } finally { v.unmount(); }
});

test('a snapshot answer of format 1 shows exactly one sentence: this jawata is older than the chat, and no page', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], { ...snapshot, format: 1 });
    const notes = v.$$('p.project-note[role="alert"]');
    assert.equal(notes.length, 1, 'one note');
    assert.equal(notes[0].textContent, 'This jawata is older than the chat: it sends snapshot format 1 and the chat reads format 2. Update jawata.');
    assert.equal(v.text(), notes[0].textContent, 'nothing else is drawn');
    assert.equal(v.$$('[data-role="stage-row"]').length, 0, 'no page');
  } finally { v.unmount(); }
});

test('a snapshot answer of format 3 shows the other sentence with 3 and 2, and no page', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], { ...snapshot, format: 3 });
    const notes = v.$$('p.project-note[role="alert"]');
    assert.equal(notes.length, 1, 'one note');
    assert.equal(notes[0].textContent, 'The page and the engine disagree on the snapshot format: the engine sent format 3, the page reads format 2.');
    assert.equal(v.$$('[data-role="stage-row"]').length, 0, 'nothing else is drawn');
  } finally { v.unmount(); }
});

test('a snapshot answer of format 2 taken from marked-two.json shows the page and no note', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], fixture('marked-two.json'));
    assert.equal(v.$$('p.project-note[role="alert"]').length, 0, 'no note');
    assert.ok(v.$$('[data-role="stage-row"]').length > 0, 'the page is drawn');
  } finally { v.unmount(); }
});

test('a rejected read shows the failure with the reason, and Read again reads once more and then shows the page', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], new Error('the engine said no'), true);
    assert.match(v.text(), /The project could not be read/);
    assert.match(v.text(), /the engine said no/);
    assert.equal(v.$$('button').filter(b => b.textContent === 'Try again').length, 0, 'no Try again button on the failed read');
    const button = v.$$('button').find(b => b.textContent === 'Read again');
    assert.ok(button, 'a Read again button is drawn');
    assert.equal(button.getAttribute('title'), 'Reads the project again. It changes nothing.', 'the Read again button has its mouseover');
    await act(async () => { button.click(); });
    assert.equal(state.calls, 2, 'Try again reads once more');
    await answer(state.pending[1], snapshot);
    assert.equal(v.$$('[data-role="stage-row"]').length, 14, 'after the retry the page is shown');
  } finally { v.unmount(); }
});

test('an object that is not a snapshot shows the failure text', async () => {
  const { source, state } = stubSource();
  const v = await mount(source);
  try {
    await answer(state.pending[0], { format: 2 });
    assert.match(v.text(), /The project could not be read/);
    assert.equal(v.$$('[data-role="stage-row"]').length, 0);
  } finally { v.unmount(); }
});
