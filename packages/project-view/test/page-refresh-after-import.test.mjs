// The page after a change of the source: the page reads the snapshot again when the source says it changed, so after an Import
// (the engine's news, or the record-file watcher) the sprints show without a reload. A change that arrives while a read is in
// work is not lost: the newer snapshot is the one drawn at the end.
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

const { ProjectPage, isProjectSnapshot } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

const SPRINT_NAMES = ['35a', '28l', '28h-bugfixes'];

/** The recorded record: the 28h fixture's one sprint, cloned as three open sprints with the names of three real sprints. */
function recordedSnapshot() {
  const base = structuredClone(fixture('stages-28h-bugfixes.json'));
  const template = base.sprints[0];
  base.sprints = SPRINT_NAMES.map((name) => ({ ...structuredClone(template), name, standing: 'open' }));
  return base;
}

/** The same record with no sprint in it: the first snapshot before anything is in the record. */
function emptySnapshot() {
  const base = recordedSnapshot();
  base.sprints = [];
  return base;
}

/** A stub source: it answers snapshot() with the snapshot it holds now, and calls every listener on fire(). */
function stubSource(snapshot) {
  const state = { snapshot, commands: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
    open() {},
  };
  return { source, state };
}

/** A stub source whose snapshot() answers only when the test resolves it, one call at a time, in the order asked. */
function heldStubSource(snapshot) {
  const state = { snapshot, pending: [], listeners: new Set() };
  const source = {
    snapshot: () => new Promise((resolve) => { state.pending.push(resolve); }),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command() { return Promise.resolve({ ok: true }); },
    open() {},
  };
  return { source, state };
}

/** Calls every listener the page registered, as the engine's news or the record-file watcher does. */
function fire(state) {
  for (const listener of [...state.listeners]) { listener(); }
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const sprintNames = (v) => v.$$('[data-role="sprint"]').map((s) => s.getAttribute('data-sprint'));

/** Polls until the predicate holds or `ms` have passed; answers whether it held. Every wait of this file is bounded by it. */
async function waitUntil(predicate, ms = 2000) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (predicate()) { return true; }
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  }
  return predicate();
}

/** Waits until the page draws the three sprint sections, or the bound passes; the assertion after it decides. */
const waitForSprints = (v) => waitUntil(() => sprintNames(v).length === SPRINT_NAMES.length);

test('the first snapshot of an empty record passes the page guard isProjectSnapshot', () => {
  assert.equal(isProjectSnapshot(emptySnapshot()), true);
});

test('after the source says it changed the page draws exactly the three sprint sections; before it draws none', async () => {
  const { source, state } = stubSource(emptySnapshot());
  const v = await mount(source);
  try {
    assert.deepEqual(sprintNames(v), [], 'before the change the page draws no sprint');
    state.snapshot = recordedSnapshot();
    fire(state);
    await waitForSprints(v);
    assert.deepEqual(sprintNames(v).sort(), [...SPRINT_NAMES].sort(), 'after the change the page draws the three sprints');
  } finally { v.unmount(); }
});

test('after the change the empty-start block and its sentences are gone', async (t) => {
  const { source, state } = stubSource(emptySnapshot());
  const v = await mount(source);
  try {
    const before = v.$('[data-role="empty-start"]') !== null;
    t.diagnostic(`before the change the page draws the empty-start block: ${before}`);
    state.snapshot = recordedSnapshot();
    fire(state);
    await waitUntil(() => v.$('[data-role="empty-start"]') === null);
    assert.equal(v.$('[data-role="empty-start"]'), null, 'no empty-start block after the change');
    assert.equal(v.container.textContent.includes('has no project plan yet'), false, 'the empty sentence is not drawn');
    assert.equal(v.container.textContent.includes('No sprints yet'), false, 'the old sentence is not drawn');
  } finally { v.unmount(); }
});

test('a change fired while a read is in work is not lost: the newer snapshot is the one drawn at the end', async () => {
  const { source, state } = heldStubSource(emptySnapshot());
  const v = await mount(source);
  try {
    assert.equal(state.pending.length, 1, 'one read is in work at mount');
    fire(state);                        // first change, while the read is in work; the held snapshot is still the empty one
    await flush();
    state.snapshot = recordedSnapshot();
    fire(state);                        // second change, with the newer snapshot already held
    await flush();
    await act(async () => { state.pending[0](emptySnapshot()); });   // the old read answers with the old snapshot
    await waitUntil(() => state.pending.length >= 2);
    assert.equal(state.pending.length, 2, 'the change that came in while reading is read once more');
    await act(async () => { state.pending[1](recordedSnapshot()); });
    await waitForSprints(v);
    assert.deepEqual(sprintNames(v).sort(), [...SPRINT_NAMES].sort(), 'the newer snapshot is drawn at the end');
  } finally {
    for (const resolve of state.pending) { resolve(state.snapshot); }   // release every held read; a resolved one changes nothing
    v.unmount();
  }
});
