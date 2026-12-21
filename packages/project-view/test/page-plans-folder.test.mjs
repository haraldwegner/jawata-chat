// Choose plans folder…: it asks first; Confirm calls the chooser once and sends no command (the host names the folder); when the answer
// carries a refusal the page says Plans folder chosen, used from jawata's next start, with the refusal as the title; the text stays until a
// snapshot names a folder.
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

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

/** A stub source: it answers snapshot() with the snapshot it holds, records every command, counts the chooser's calls, and lets a test push a new snapshot. */
function stubSource(snapshot, answers = [], chosen = { path: '/p/plans', refusal: null }) {
  const state = { snapshot, commands: [], chooserCalls: 0, answers: [...answers], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged: (listener) => { state.listeners.add(listener); return () => state.listeners.delete(listener); },
    command(command) {
      state.commands.push(command);
      const next = state.answers.length > 0 ? state.answers.shift() : { ok: true };
      return Promise.resolve(next);
    },
    open() {},
    choosePlansFolder() { state.chooserCalls += 1; return Promise.resolve(chosen); },
    // the host's way to tell the page the answer of a plans-folder move it made itself (the right click)
    onPlansFolderAnswer: (listener) => { state.answerListeners.add(listener); return () => state.answerListeners.delete(listener); },
  };
  state.answerListeners = new Set();
  state.tell = (answer) => { for (const listener of [...state.answerListeners]) { listener(answer); } };
  state.push = (next) => { state.snapshot = next; for (const listener of [...state.listeners]) { listener(); } };
  return { source, state };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await act(async () => { await flush(); });
  return {
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await act(async () => { await flush(); }); },
    settle: async () => { await act(async () => { await flush(); }); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const QUESTION = 'Choose a plans folder? Your record of sprints moves to the folder you choose.';
const CHOSEN_TEXT = 'Plans folder chosen: plans · used from jawata\'s next start';
const noPlansFolder = () => { const s = structuredClone(fixture('empty.json')); s.plansFolder = null; return s; };
const withPlansFolder = () => { const s = structuredClone(fixture('empty.json')); s.plansFolder = '/p/plans'; return s; };

test('a click on Choose plans folder… sends no command, does not call the chooser, and shows the question', async () => {
  const { source, state } = stubSource(noPlansFolder());
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    assert.deepEqual(state.commands, []);
    assert.equal(state.chooserCalls, 0);
    assert.equal(v.$('[data-role="question-text"]').textContent, QUESTION);
  } finally { v.unmount(); }
});

test('Cancel sends nothing and the chooser stays uncalled', async () => {
  const { source, state } = stubSource(noPlansFolder());
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, []);
    assert.equal(state.chooserCalls, 0);
  } finally { v.unmount(); }
});

test('Confirm calls the chooser once and sends no command, whatever the answer', async () => {
  for (const answer of [{ path: '/p/plans', refusal: null }, { path: '/p/plans', refusal: 'a run exists' }, null]) {
    const { source, state } = stubSource(noPlansFolder(), [], answer);
    const v = await mount(source);
    try {
      await v.click(v.$('[data-role="choose-plans-folder"]'));
      await v.click(v.$('[data-role="confirm-question"]'));
      assert.equal(state.chooserCalls, 1);
      assert.deepEqual(state.commands, []);
    } finally { v.unmount(); }
  }
});

test('Confirm with a refusal shows Plans folder chosen, used from jawata\'s next start, with the refusal as the title', async () => {
  const { source } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: 'a run exists' });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(v.text().includes(CHOSEN_TEXT), 'the chosen folder is said with its refusal');
    assert.equal(v.$('[data-role="plans-folder-chosen"]').getAttribute('title'), 'a run exists');
  } finally { v.unmount(); }
});

test('Confirm with an answer that has no refusal shows no chosen text', async () => {
  const { source } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: null });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(!v.text().includes('used from jawata\'s next start'));
  } finally { v.unmount(); }
});

test('Confirm with the chooser answering null shows no chosen text', async () => {
  const { source } = stubSource(noPlansFolder(), [], null);
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(!v.text().includes('used from jawata\'s next start'));
  } finally { v.unmount(); }
});

test('the chosen text stays after a new snapshot with plansFolder null, and goes when a snapshot names a folder', async () => {
  const { source, state } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: 'a run exists' });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    state.push(noPlansFolder());
    await v.settle();
    assert.ok(v.text().includes(CHOSEN_TEXT), 'still said while no folder is named');
    state.push(withPlansFolder());
    await v.settle();
    assert.ok(!v.text().includes('used from jawata\'s next start'), 'gone once a folder is named');
  } finally { v.unmount(); }
});

const OTHER_TEXT = 'Plans folder chosen: other-plans · used from jawata\'s next start';
const otherFolder = () => { const s = structuredClone(fixture('empty.json')); s.plansFolder = '/x/other-plans'; return s; };

test('a refused move told by the host while a folder is ALREADY named says used from next start with the refusal as title, and the chooser button stays absent', async () => {
  const { source, state } = stubSource(withPlansFolder());
  const v = await mount(source);
  try {
    assert.equal(v.$('[data-role="choose-plans-folder"]'), null, 'the chooser is drawn only while no folder is named');
    await act(async () => { state.tell({ path: '/x/other-plans', refusal: 'a run of the marked stages is going: the record is not moved while a run exists' }); });
    await v.settle();
    assert.ok(v.text().includes(OTHER_TEXT), 'the sentence is drawn although a folder is named');
    assert.equal(v.$('[data-role="plans-folder-chosen"]').getAttribute('title'), 'a run of the marked stages is going: the record is not moved while a run exists');
    assert.equal(v.$('[data-role="choose-plans-folder"]'), null);
  } finally { v.unmount(); }
});

test('the told sentence stays while later snapshots still name the OLD folder, and goes when a snapshot names the chosen path', async () => {
  const { source, state } = stubSource(withPlansFolder());
  const v = await mount(source);
  try {
    await act(async () => { state.tell({ path: '/x/other-plans', refusal: 'a run of the marked stages is going: the record is not moved while a run exists' }); });
    await v.settle();
    state.push(withPlansFolder());
    await v.settle();
    assert.ok(v.text().includes(OTHER_TEXT), 'still said while the old folder is named');
    state.push(otherFolder());
    await v.settle();
    assert.ok(!v.text().includes('used from jawata\'s next start'), 'gone once the snapshot names the chosen path');
  } finally { v.unmount(); }
});

test('a told answer without a refusal draws no sentence', async () => {
  const { source, state } = stubSource(withPlansFolder());
  const v = await mount(source);
  try {
    await act(async () => { state.tell({ path: '/x/other-plans', refusal: null }); });
    await v.settle();
    assert.ok(!v.text().includes('used from jawata\'s next start'));
  } finally { v.unmount(); }
});

test('before any command the page shows no used-from-next-start text', async () => {
  const { source } = stubSource(noPlansFolder());
  const v = await mount(source);
  try {
    assert.ok(!v.text().includes('used from jawata\'s next start'));
  } finally { v.unmount(); }
});

const NO_FOLDER = 'no folder /p/plans: a plans folder is a folder that exists';
const KEPT = 'the record is kept in /p/plans already';
const GOING = 'a run of the marked stages is going: the record is not moved while a run exists';
const IN_WORK = 'order o1 is in work: the record is not moved while an order is in work';

test('a refusal that is not a wait (no folder) shows no used-from-next-start text, and a plans-folder-refused span with the refusal', async () => {
  const { source } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: NO_FOLDER });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(!v.text().includes('used from jawata\'s next start'));
    assert.equal(v.$('[data-role="plans-folder-chosen"]'), null);
    assert.equal(v.$('[data-role="plans-folder-refused"]').textContent, `Plans folder not changed: ${NO_FOLDER}`);
    assert.equal(v.$('[data-role="plans-folder-refused"]').getAttribute('title'), NO_FOLDER);
  } finally { v.unmount(); }
});

test('a refusal that is not a wait (kept already) shows no used-from-next-start text and a plans-folder-refused span', async () => {
  const { source } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: KEPT });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(!v.text().includes('used from jawata\'s next start'));
    assert.ok(v.$('[data-role="plans-folder-refused"]'), 'the refused span is drawn');
  } finally { v.unmount(); }
});

test('a refusal of a run that is going keeps the chosen text with that refusal as the title', async () => {
  const { source } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: GOING });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(v.text().includes(CHOSEN_TEXT));
    assert.equal(v.$('[data-role="plans-folder-chosen"]').getAttribute('title'), GOING);
  } finally { v.unmount(); }
});

test('a refusal of an order in work keeps the chosen text with that refusal as the title', async () => {
  const { source } = stubSource(noPlansFolder(), [], { path: '/p/plans', refusal: IN_WORK });
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.ok(v.text().includes(CHOSEN_TEXT));
    assert.equal(v.$('[data-role="plans-folder-chosen"]').getAttribute('title'), IN_WORK);
  } finally { v.unmount(); }
});
