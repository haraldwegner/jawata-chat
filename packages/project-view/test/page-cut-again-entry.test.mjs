// B2 (28i R1.2-3 round 5, ruling 38): the start-up document row's ⋯ menu gives the order Cut into sprints again: asked first, sent once, on Confirm only.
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

const QUESTION = 'Cut this start-up document into sprints again?';
const ENTRY_TITLE = 'Asks jawata in the chat to cut this start-up document into sprints again, adding the sprints the record lacks. You are asked first.';

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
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

test('the ⋯ menu of the start-up document row holds the group asks jawata in the chat, with the Cut into sprints again entry before the Open entry', async () => {
  const { source } = stubSource(fixture('cut-again.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="startup-more"]'));
    const menu = v.$('[data-role="startup-menu"]');
    assert.ok(menu, 'the startup menu opens');
    assert.ok(menu.textContent.includes('asks jawata in the chat'), 'the menu holds the group label asks jawata in the chat');
    const cut = v.$$('[data-role="startup-cut-again-entry"]');
    assert.equal(cut.length, 1, 'exactly one Cut into sprints again entry');
    assert.equal(cut[0].textContent, 'Cut into sprints again', 'the entry reads Cut into sprints again');
    const buttons = v.$$('[data-role="startup-menu"] button');
    assert.equal(buttons.length, 2, 'the menu holds the cut entry and the open entry, and no other button');
    assert.equal(buttons[0], cut[0], 'the cut entry is the first button of the menu');
    const open = v.$('[data-role="startup-open-entry"]');
    assert.ok(open, 'the open entry is drawn');
    assert.ok((cut[0].compareDocumentPosition(open) & 4) !== 0, 'the open entry comes after the group');
  } finally { v.unmount(); }
});

test('choosing Cut into sprints again asks Cut this start-up document into sprints again?, Cancel sends nothing, and Confirm sends give_order CUT_AGAIN with the path once', async () => {
  const { source, state } = stubSource(fixture('cut-again.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="startup-more"]'));
    await v.click(v.$('[data-role="startup-cut-again-entry"]'));
    assert.deepEqual(state.commands, [], 'one click sends nothing');
    assert.equal(v.$('[data-role="question-text"]')?.textContent, QUESTION, 'the question reads Cut this start-up document into sprints again?');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    await v.click(v.$('[data-role="startup-more"]'));
    await v.click(v.$('[data-role="startup-cut-again-entry"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'CUT_AGAIN', subject: '/plans/startup-28p.md' } }], 'Confirm sends give_order CUT_AGAIN once, with the document path');
    assert.equal(v.$('[data-role="question-text"]'), null, 'Confirm ends the question');
  } finally { v.unmount(); }
});

test('with closed-startup-missing.json the same flow sends the subject /plans/startup-28n.md', async () => {
  const { source, state } = stubSource(fixture('closed-startup-missing.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="startup-more"]'));
    await v.click(v.$('[data-role="startup-cut-again-entry"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'CUT_AGAIN', subject: '/plans/startup-28n.md' } }], 'the subject is the path sprint 28n was cut from');
  } finally { v.unmount(); }
});

test('with no CUT_AGAIN key in orderWords the menu holds no cut entry and no group label, only the Open entry', async () => {
  const snap = fixture('cut-again.json');
  delete snap.orderWords.CUT_AGAIN;
  const { source } = stubSource(snap);
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="startup-more"]'));
    assert.equal(v.$('[data-role="startup-cut-again-entry"]'), null, 'no cut entry is drawn');
    const menu = v.$('[data-role="startup-menu"]');
    assert.ok(menu, 'the startup menu opens');
    assert.ok(!menu.textContent.includes('asks jawata in the chat'), 'no group label is drawn');
    assert.equal(v.$$('[data-role="startup-menu"] button').length, 1, 'only the Open entry is drawn');
    assert.ok(v.$('[data-role="startup-open-entry"]'), 'the open entry is drawn');
  } finally { v.unmount(); }
});

test('with two start-up documents each row sends its own path', async () => {
  const snap = fixture('cut-again.json');
  snap.sprints = [
    { ...snap.sprints[0], name: '28a', cutFrom: '/plans/a.md' },
    { ...snap.sprints[1], name: '28b', cutFrom: '/plans/b.md' },
  ];
  const { source, state } = stubSource(snap);
  const v = await mount(source);
  try {
    const rows = v.$$('[data-role="startup-document"]');
    assert.equal(rows.length, 2, 'two start-up document rows are drawn');
    for (const row of rows) {
      await v.click(row.querySelector('[data-role="startup-more"]'));
      await v.click(v.$('[data-role="startup-cut-again-entry"]'));
      await v.click(v.$('[data-role="confirm-question"]'));
    }
    assert.deepEqual(
      state.commands.map((c) => c.arguments.subject),
      rows.map((row) => row.dataset.path),
      'each row sends its own path, in row order',
    );
    assert.ok(state.commands.every((c) => c.arguments.kind === 'CUT_AGAIN'), 'every command is CUT_AGAIN');
  } finally { v.unmount(); }
});

test('the entry title is the page sentence, not empty, and not equal to the engine words of orderWords.CUT_AGAIN', async () => {
  const snap = fixture('cut-again.json');
  const { source } = stubSource(snap);
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="startup-more"]'));
    const entry = v.$('[data-role="startup-cut-again-entry"]');
    assert.ok(entry, 'the cut entry is drawn');
    const title = entry.getAttribute('title');
    assert.ok(title && title.length > 0, 'the entry has a title');
    assert.equal(title, ENTRY_TITLE, 'the title is the page sentence');
    assert.notEqual(title, snap.orderWords.CUT_AGAIN, 'the title is not the engine order words');
  } finally { v.unmount(); }
});
