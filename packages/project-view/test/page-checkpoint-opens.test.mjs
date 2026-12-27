// The checkpoint mark of a reached stage is a click target: it opens the checkpoint's summary document (its title says so),
// Enter does the same, a stage whose summary is null keeps its plain mark, and a stage without a checkpoint draws no mark.
// The recorded state is the engine's own: fixtures/checkpoint-summary.json (its stage at line 244 carries the summary, line 280 holds null).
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
const contract = () => fixture('checkpoint-summary.json');
const SUMMARY = '/home/me/fixture/checkpoint-summary/plans/28f-evidence/c1b2-checkpoint-summary.md';
const REACHED = 'Its checkpoint: reached. Click to open its summary.';
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot(), records every command and every open(path) call.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], opened: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      return Promise.resolve({ ok: true });
    },
    open(path) { state.opened.push(path); },
  };
  return { source, state };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    key: async (el, key) => {
      await act(async () => { el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })); });
      await flush();
    },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const marks = (v) => v.$$('[data-role="checkpoint-mark"]');
const reachedMark = (v) => marks(v).find(m => m.getAttribute('title') === REACHED);
const plainMark = (v) => marks(v).find(m => (m.getAttribute('title') ?? '').startsWith('Ends in checkpoint'));

test('the reached stage checkpoint mark has the reached title and role button', async () => {
  const { source } = stubSource(contract());
  const v = await mount(source);
  try {
    const mark = reachedMark(v);
    assert.ok(mark, 'no checkpoint mark carries the reached title');
    assert.equal(mark.getAttribute('role'), 'button');
  } finally { v.unmount(); }
});

test('clicking the reached mark opens its summary once and sends no command', async () => {
  const { source, state } = stubSource(contract());
  const v = await mount(source);
  try {
    await v.click(reachedMark(v));
    assert.deepEqual(state.opened, [SUMMARY], 'the click did not open the summary once');
    assert.deepEqual(state.commands, [], 'the click sent a command');
  } finally { v.unmount(); }
});

test('pressing Enter on the reached mark opens its summary', async () => {
  const { source, state } = stubSource(contract());
  const v = await mount(source);
  try {
    await v.key(reachedMark(v), 'Enter');
    assert.deepEqual(state.opened, [SUMMARY], 'Enter did not open the summary');
  } finally { v.unmount(); }
});

test('a stage whose summary is null keeps its plain mark: no role, and a click opens nothing', async () => {
  // The recorded state's only null summary sits on a stage without a checkpoint (it draws no mark), so the test sets the summary of
  // each stage that has a checkpoint to null, in memory only.
  const snap = contract();
  for (const sp of snap.sprints) { for (const st of sp.stages) { if (st.checkpoint) { st.checkpointSummary = null; } } }
  const { source, state } = stubSource(snap);
  const v = await mount(source);
  try {
    const mark = plainMark(v);
    assert.ok(mark, 'no plain checkpoint mark with the Ends in checkpoint title');
    assert.equal(mark.getAttribute('role'), null, 'the plain mark has a role');
    await v.click(mark);
    assert.deepEqual(state.opened, [], 'a click on the plain mark opened a document');
  } finally { v.unmount(); }
});

test('a state whose stage rows lack checkpointSummary draws the marks as today and does not throw', async () => {
  const state = contract();
  for (const sprint of state.sprints) { for (const st of sprint.stages) { delete st.checkpointSummary; } }
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    assert.ok(plainMark(v), 'no plain checkpoint mark is drawn');
    assert.equal(reachedMark(v), undefined, 'a mark claims reached without a summary');
  } finally { v.unmount(); }
});

test('a stage without a checkpoint draws no mark', async () => {
  const state = contract();
  const expected = state.sprints.flatMap(sp => sp.stages).filter(st => typeof st.checkpoint === 'string' && st.checkpoint !== '').length;
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    assert.equal(marks(v).length, expected, 'the marks drawn are not the stages that have a checkpoint');
  } finally { v.unmount(); }
});

test('the guard accepts the summary state and refuses a stage whose checkpointSummary is a number', () => {
  assert.equal(isProjectSnapshot(contract()), true, 'the contract state is refused by the guard');
  const broken = contract();
  broken.sprints[0].stages[0].checkpointSummary = 7;
  assert.equal(isProjectSnapshot(broken), false, 'a stage with a numeric checkpointSummary is accepted by the guard');
});
