// The project page's actions: the mark box and the release buttons send engine commands, starting work is a prompt to the chat, and the page
// never changes what it draws because of a command: it waits for the engine's news and re-reads.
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
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds, records every command and prompt, and answers each command with the next
// answer it is given (or rejects when told to).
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
    prompt(text) { state.prompts.push(text); },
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
    button: (label) => [...container.querySelectorAll('button')].find(b => b.textContent === label),
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the mark box of a marked row sends unmark, and of an unmarked row sends mark, with that row sprint and stage', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    await v.click(v.row('1').querySelector('[data-role="mark"]'));
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.deepEqual(state.commands, [
      { name: 'unmark', arguments: { sprint: '28j', stage: '1' } },
      { name: 'mark', arguments: { sprint: '28j', stage: '2' } },
    ]);
  } finally { v.unmount(); }
});

test('Gets a release sends release_yes and No release sends release_no, with that row sprint and stage', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="release-yes"]'));
    await v.click(v.row('2').querySelector('[data-role="release-no"]'));
    assert.deepEqual(state.commands, [
      { name: 'release_yes', arguments: { sprint: '28j', stage: '2' } },
      { name: 'release_no', arguments: { sprint: '28j', stage: '2' } },
    ]);
  } finally { v.unmount(); }
});

test('Release… on a Waiting for you row sends release_order for that row', async () => {
  const { source, state } = stubSource(fixture('release-waiting.json'));
  const v = await mount(source);
  try {
    const waiting = v.$('[data-role="waiting-row"]');
    assert.ok(waiting, 'the fixture has one waiting row');
    await v.click(waiting.querySelector('button'));
    assert.deepEqual(state.commands, [{ name: 'release_order', arguments: { sprint: '28j', stage: '1' } }]);
  } finally { v.unmount(); }
});

test('Run the marked stages (3) sends the run command once from the top entry and once from the row menu, and no prompt', async () => {
  const snapshot = fixture('marked-three.json');
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(v.button('Run the marked stages (3)'));
    assert.deepEqual(state.commands, [{ name: 'run' }], 'the top action sends the run command once');
    assert.deepEqual(state.prompts, [], 'the top action sends no prompt');
    await v.click(v.$('[data-role="row-run-marked"]'));
    assert.deepEqual(state.commands, [{ name: 'run' }, { name: 'run' }], 'the row menu entry sends the run command once more');
    assert.deepEqual(state.prompts, [], 'the row menu entry sends no prompt');
  } finally { v.unmount(); }
});

test('a refused run shows Refused with the reason from the engine', async () => {
  const { source } = stubSource(fixture('marked-three.json'), [{ ok: false, refused: 'the run is paused' }]);
  const v = await mount(source);
  try {
    await v.click(v.button('Run the marked stages (3)'));
    assert.match(v.text(), /Refused: the run is paused/);
  } finally { v.unmount(); }
});

test('Start a sprint on the empty start prompts the chat with the exact text', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.button('Start a sprint'));
    assert.deepEqual(state.prompts, ['Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).']);
  } finally { v.unmount(); }
});

test('a refused answer shows Refused with the reason, and a later accepted answer removes it', async () => {
  const { source } = stubSource(fixture('marked-two.json'), [{ ok: false, refused: 'only he may' }, { ok: true }]);
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.match(v.text(), /Refused: only he may/);
    await v.click(v.row('2').querySelector('[data-role="release-no"]'));
    assert.doesNotMatch(v.text(), /Refused: only he may/);
  } finally { v.unmount(); }
});

test('a command that rejects shows The command could not be sent with the reason', async () => {
  const { source } = stubSource(fixture('marked-two.json'), [new Error('the engine is gone')]);
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.match(v.text(), /The command could not be sent: the engine is gone/);
  } finally { v.unmount(); }
});

test('after a click the stage rows are unchanged until the engine news arrives and a new snapshot is read', async () => {
  const snapshot = fixture('marked-two.json');
  const { source, state, notify } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.equal(state.commands.length, 1);
    assert.equal(v.row('2').querySelector('[data-role="mark"]').checked, false, 'the row is not changed by the command answer');
    const changed = structuredClone(snapshot);
    changed.sprints[0].stages[1].mark = true;
    state.snapshot = changed;
    notify();
    await flush();
    assert.equal(v.row('2').querySelector('[data-role="mark"]').checked, true, 'after the news the page shows the new snapshot');
  } finally { v.unmount(); }
});
