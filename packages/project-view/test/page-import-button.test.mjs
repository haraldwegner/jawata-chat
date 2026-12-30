// Import button on the Jawata Sprint Dashboard: with found sprints not in the record yet, one Import button hands the import to the chat
// as his word import does (give_order, kind IMPORT, empty subject); it asks first and sends nothing before Confirm.
// With no found sprint there is no button. The per-sprint entry still sends import_sprint for its own sprint.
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

// A stub source: it answers snapshot() with the snapshot it holds, records every command, and answers each command ok.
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
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const questionText = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;

/** The import fixture as the engine writes it; `found` replaces the found sprints and `orders` the order list. */
function snap({ found, orders } = {}) {
  const s = fixture('import-found.json');
  if (found !== undefined) { s.notInTheRecordYet.sprints = found; s.notInTheRecordYet.count = found.length; }
  if (orders !== undefined) { s.orders = orders; }
  return s;
}

test('with found sprints not in the record yet, one Import button asks the chat question and sends nothing until Confirm, which sends give_order IMPORT with an empty subject', async () => {
  const { source, state } = stubSource(snap());
  const v = await mount(source);
  try {
    const button = v.$('[data-role="import-order"]');
    assert.equal(button !== null, true, 'the dashboard draws one Import button for found sprints');
    assert.equal(button.textContent, 'Import', 'the button reads Import');
    await v.click(button);
    assert.equal(questionText(v), fixture('import-found.json').orderWords.IMPORT, 'the question is the engine words the fixture carries for IMPORT');
    assert.deepEqual(state.commands, [], 'nothing is sent before Confirm');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'IMPORT', subject: '' } }]);
  } finally { v.unmount(); }
});

test('with no found sprint not in the record yet, the dashboard draws no Import button', async () => {
  const { source } = stubSource(snap({ found: [] }));
  const v = await mount(source);
  try {
    assert.equal(v.$('[data-role="import-order"]') === null, true, 'no Import button when the count is 0');
  } finally { v.unmount(); }
});

test('the per-sprint entry still sends import_sprint with the found sprint name', async () => {
  const { source, state } = stubSource(snap());
  const v = await mount(source);
  try {
    const sprint = fixture('import-found.json').notInTheRecordYet.sprints[0].name;
    await v.click(v.$('[data-role="found-more"]'));
    const entry = v.$('[data-role="import-sprint"]');
    assert.equal(entry !== null, true, 'the found sprint menu holds the take-into-the-record entry');
    await v.click(entry);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'import_sprint', arguments: { sprint } }]);
  } finally { v.unmount(); }
});

test('the order the Import button sends has the kind of the IMPORT row in the order list', async () => {
  const orders = [{ id: 'o1', kind: 'IMPORT', state: 'WAITING', words: 'Import the existing sprints', waits: '', withdrawable: true }];
  const { source, state } = stubSource(snap({ orders }));
  const v = await mount(source);
  try {
    const listed = orders.find(o => o.kind === 'IMPORT');
    assert.equal(listed !== undefined, true, 'the order list names an IMPORT row');
    await v.click(v.$('[data-role="import-order"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.equal(state.commands.length, 1, 'one command is sent');
    assert.equal(state.commands[0].name, 'give_order');
    assert.equal(state.commands[0].arguments.kind, listed.kind, 'the button sends the kind the order list names');
    assert.equal(state.commands[0].arguments.subject, '', 'the button sends an empty subject, as the IMPORT order has none');
  } finally { v.unmount(); }
});
