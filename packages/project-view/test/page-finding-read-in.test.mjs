// The sprint head holds a Read in findings button when the page has a file chooser: it asks for the ledger file, then the stages file, and sends finding_read_in once with both paths; a null answer sends nothing.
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

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], listeners: new Set() };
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
    open() {},
  };
  return { source, state };
}

// A file chooser stand-in: it records the titles it is asked and answers from a list.
function chooser(answers) {
  const asked = [];
  const left = [...answers];
  const choose = (title) => { asked.push(title); return Promise.resolve(left.length > 0 ? left.shift() : null); };
  return { choose, asked };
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
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

async function click(button) {
  await act(async () => { button.click(); });
  await flush();
}

// the read-in entry sits in the sprint's menu (R1.2's mock-up layout): the menu's ⋯ button opens it first
async function readInOf(page) {
  const more = page.$('[data-role="sprint"][data-sprint="28j"] [data-role="sprint-head"] [data-role="sprint-more"]');
  if (more) { await click(more); }
  return page.$('[data-role="sprint"][data-sprint="28j"] [data-role="sprint-head"] [data-role="finding-read-in"]');
}

test('with the chooser answering the ledger and the stages file, one click on the read-in button of sprint 28j asks twice and sends finding_read_in once with both paths', async () => {
  const { source, state } = stubSource(fixture('findings.json'));
  const picker = chooser(['/x/ledger.md', '/x/stages.md']);
  source.chooseFile = picker.choose;
  const page = await mount(source);
  try {
    const button = await readInOf(page);
    assert.ok(button, 'the sprint menu of 28j holds a Read in findings entry');
    assert.equal(button.textContent, 'Read in findings…', 'its label: R1.2 ends an entry that opens a chooser with …');
    await click(button);
    assert.deepEqual(picker.asked, ['Choose the ledger file', 'Choose the stages file'], 'the chooser is asked for the ledger, then for the stages file');
    assert.deepEqual(state.commands, [{ name: 'finding_read_in', arguments: { sprint: '28j', ledger: '/x/ledger.md', stages: '/x/stages.md' } }], 'one finding_read_in with the sprint and both paths');
  } finally {
    page.unmount();
  }
});

test('when the first chooser answers null, one click sends nothing and the chooser was asked once', async () => {
  const { source, state } = stubSource(fixture('findings.json'));
  const picker = chooser([null]);
  source.chooseFile = picker.choose;
  const page = await mount(source);
  try {
    const button = await readInOf(page);
    assert.ok(button, 'the sprint menu of 28j holds a Read in findings entry');
    await click(button);
    assert.deepEqual(picker.asked, ['Choose the ledger file'], 'the chooser was asked once, for the ledger');
    assert.equal(state.commands.length, 0, 'nothing is sent');
  } finally {
    page.unmount();
  }
});

test('when the second chooser answers null, one click sends nothing and the chooser was asked twice', async () => {
  const { source, state } = stubSource(fixture('findings.json'));
  const picker = chooser(['/x/ledger.md', null]);
  source.chooseFile = picker.choose;
  const page = await mount(source);
  try {
    const button = await readInOf(page);
    assert.ok(button, 'the sprint menu of 28j holds a Read in findings entry');
    await click(button);
    assert.deepEqual(picker.asked, ['Choose the ledger file', 'Choose the stages file'], 'the chooser was asked twice');
    assert.equal(state.commands.length, 0, 'nothing is sent');
  } finally {
    page.unmount();
  }
});

test('with a source that has no chooseFile, the sprint head of 28j holds no read-in button', async () => {
  const { source } = stubSource(fixture('findings.json'));
  const page = await mount(source);
  try {
    assert.equal(await readInOf(page), null, 'no Read in findings button without a file chooser');
  } finally {
    page.unmount();
  }
});
