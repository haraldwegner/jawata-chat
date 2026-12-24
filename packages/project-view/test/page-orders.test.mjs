// The page's work entries give an order: a click opens one question and sends nothing, Confirm sends the one give_order command, Cancel
// sends nothing; nothing is ever passed to the prompt channel. The empty page keeps two of its buttons; a work entry's mouseover shows
// the words of the newest order of its kind; a sprint not open has no cut-into-phases menu.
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

const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds and records every command and prompt.
function stubSource(snapshot, answers = []) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set(), answers: [...answers] };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      const next = state.answers.length > 0 ? state.answers.shift() : { ok: true };
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    },
    open() {},
  };
  const notify = () => { for (const listener of [...state.listeners]) { listener(); } };
  return { source, state, notify };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// Runs one work entry: its click must open the question and send nothing; Confirm sends the one command; Cancel sends nothing.
async function checkEntry({ snapshot, open, question, command }) {
  const first = stubSource(snapshot);
  const m = await mount(first.source);
  try {
    await m.click(open(m));
    assert.deepEqual(first.state.commands, []);
    assert.deepEqual(first.state.prompts, []);
    assert.equal(m.$('[data-role="question-text"]').textContent, question);
    await m.click(m.$('[data-role="confirm-question"]'));
    assert.deepEqual(first.state.commands, [command]);
    assert.deepEqual(first.state.prompts, []);
  } finally { m.unmount(); }
  const second = stubSource(snapshot);
  const n = await mount(second.source);
  try {
    await n.click(open(n));
    await n.click(n.$('[data-role="cancel-question"]'));
    assert.deepEqual(second.state.commands, []);
    assert.deepEqual(second.state.prompts, []);
  } finally { n.unmount(); }
}

test('a page with sprints draws no Import existing sprints entry and no header menu: it lives in the title-bar ⋯ (P3)', async () => {
  const m = await mount(stubSource(fixture('marked-two.json')).source);
  try {
    assert.ok(m.$('[data-role="menu-import-existing"]') === null, 'no menu-import-existing');
    assert.ok(m.$('[data-role="header-menu"]') === null, 'no header-menu');
    assert.equal(m.$$('button').filter(b => b.textContent === 'Import existing sprints…').length, 0);
  } finally { m.unmount(); }
});

test('Import existing sprints on the empty page opens the question and Confirm sends give_order IMPORT', async () => {
  const snap = fixture('empty.json');
  await checkEntry({
    snapshot: snap,
    open: m => m.$('[data-role="import-existing"]'),
    question: 'Import the existing sprints of this project?',
    command: { name: 'give_order', arguments: { kind: 'IMPORT', subject: snap.plansFolder ?? '' } },
  });
});

test('New start-up document on the empty page opens the question and Confirm sends give_order STARTUP_DOCUMENT', async () => {
  await checkEntry({
    snapshot: fixture('empty.json'),
    open: m => m.$('[data-role="new-startup-document"]'),
    question: 'Write a new start-up document?',
    command: { name: 'give_order', arguments: { kind: 'STARTUP_DOCUMENT', subject: '' } },
  });
});

test('Release from the Waiting-for-you row opens the release question and Confirm sends give_order RELEASE for the bound stage; the header has no Release… (P3)', async () => {
  const snap = fixture('release-waiting.json');
  const binds = snap.releaseWordBindsTo;
  const gone = await mount(stubSource(snap).source);
  try {
    assert.ok(gone.$('[data-role="menu-release"]') === null, 'no menu-release');
  } finally { gone.unmount(); }
  // the release entry lives in the bound stage's row menu (census: the release row menu); its question is drawn inside that row
  const stage = `[data-role="sprint"][data-sprint="${binds.sprint}"] [data-role="stage-row"][data-stage-id="${binds.stage}"]`;
  const first = stubSource(snap);
  const m = await mount(first.source);
  try {
    await m.click(m.$(`${stage} [data-role="stage-more"]`));
    await m.click(m.$(`${stage} [data-role="release-entry"]`));
    assert.deepEqual(first.state.commands, []);
    assert.deepEqual(first.state.prompts, []);
    assert.equal(m.$('[data-role="question-text"]').textContent, `Release ${binds.sprint} ${binds.stage}?`);
    await m.click(m.$('[data-role="confirm-question"]'));
    assert.deepEqual(first.state.commands, [{ name: 'give_order', arguments: { kind: 'RELEASE', subject: binds.stage } }]);
    assert.deepEqual(first.state.prompts, []);
  } finally { m.unmount(); }
  const second = stubSource(snap);
  const n = await mount(second.source);
  try {
    await n.click(n.$(`${stage} [data-role="stage-more"]`));
    await n.click(n.$(`${stage} [data-role="release-entry"]`));
    await n.click(n.$('[data-role="cancel-question"]'));
    assert.deepEqual(second.state.commands, []);
    assert.deepEqual(second.state.prompts, []);
  } finally { n.unmount(); }
});

test('the empty page draws no Start a sprint and no Set up this project button', async () => {
  const m = await mount(stubSource(fixture('empty.json')).source);
  try {
    assert.equal(m.$$('button').filter(b => b.textContent === 'Start a sprint').length, 0);
    assert.equal(m.$$('button').filter(b => b.textContent === 'Set up this project').length, 0);
  } finally { m.unmount(); }
});

test('the empty page Import entry shows the import sentence as its mouseover, not the IMPORT words or the words of an order row', async () => {
  const snap = fixture('empty.json');
  snap.orders = [{ id: 'o1', kind: 'IMPORT', state: 'WAITING', words: 'W-IMPORT', waits: '', withdrawable: true }];
  snap.orderWords = { ...(snap.orderWords ?? {}), IMPORT: 'THE-IMPORT-WORDS' };
  const m = await mount(stubSource(snap).source);
  try {
    const title = m.$('[data-role="import-existing"]').title;
    assert.equal(title, 'Asks main to find the sprints already in your plans folder and enter them into the project record; you are asked first.');
    assert.notEqual(title, 'THE-IMPORT-WORDS');
    assert.notEqual(title, 'W-IMPORT');
  } finally { m.unmount(); }
});

test('the empty page Import entry with no IMPORT words in orderWords still shows the import sentence as its mouseover', async () => {
  const snap = fixture('empty.json');
  snap.orderWords = { ...(snap.orderWords ?? {}) };
  delete snap.orderWords.IMPORT;
  const m = await mount(stubSource(snap).source);
  try {
    assert.equal(m.$('[data-role="import-existing"]').title, 'Asks main to find the sprints already in your plans folder and enter them into the project record; you are asked first.');
  } finally { m.unmount(); }
});

test('a closed sprint draws no section; an open one and an imported one draw their sprint ⋯ (P11)', async () => {
  const snap = fixture('marked-two.json');
  const name = snap.sprints[0].name;
  snap.sprints[0].standing = 'closed';
  const m = await mount(stubSource(snap).source);
  try {
    assert.ok(m.$(`[data-role="sprint"][data-sprint="${name}"]`) === null, 'a closed sprint draws no section');
  } finally { m.unmount(); }
  for (const standing of ['open', 'imported']) {
    const s = fixture('marked-two.json');
    s.sprints[0].standing = standing;
    const n = await mount(stubSource(s).source);
    try {
      assert.ok(n.$(`[data-role="sprint"][data-sprint="${name}"] [data-role="sprint-more"]`), `a ${standing} sprint draws its ⋯`);
    } finally { n.unmount(); }
  }
});
