// The page draws the engine's findings: a stage row lists its findings in the engine's order with their states, draws the engine's findings bar
// (the page counts nothing itself), and the Waiting for you list draws a seeLive row as See live, with one Seen live button.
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
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the stage row lists its three findings in the engine order, each with its id, state word and text', async () => {
  const { source } = stubSource(fixture('findings.json'));
  const page = await mount(source);
  try {
    const row = page.$('[data-role="stage-row"]');
    assert.ok(row, 'the stage row is drawn');
    const findings = [...row.querySelectorAll('[data-role="finding"]')];
    assert.equal(findings.length, 3, 'three finding elements');
    assert.deepEqual(findings.map(el => el.getAttribute('data-finding')), ['f1', 'f2', 'f3'], 'engine order f1, f2, f3');
    assert.deepEqual(findings.map(el => el.getAttribute('data-state')), ['OPEN', 'BUILT', 'SEEN_LIVE'], 'the engine state words');
    assert.deepEqual(
      findings.map(el => el.querySelector('[data-role="finding-state"]')?.textContent),
      ['open', 'built', 'seen live'],
      'each draws its state in words',
    );
    assert.ok(findings[0].textContent.includes('the button does nothing'), 'f1 draws its text');
    assert.ok(findings[1].textContent.includes('the label is wrong'), 'f2 draws its text');
    assert.ok(findings[2].textContent.includes('the page is slow'), 'f3 draws its text');
  } finally {
    page.unmount();
  }
});

test('the stage row draws the engine findings bar, and counts nothing itself', async () => {
  const first = await mount(stubSource(fixture('findings.json')).source);
  try {
    const bar = first.$('[data-role="findings-bar"]');
    assert.ok(bar, 'the findings bar is drawn');
    assert.equal(bar.textContent, 'findings 1 of 3', 'the engine bar for findings.json');
  } finally {
    first.unmount();
  }

  const copy = fixture('findings.json');
  copy.sprints[0].stages[0].findingsBar = { done: 2, homed: 5 };
  const second = await mount(stubSource(copy).source);
  try {
    const bar = second.$('[data-role="findings-bar"]');
    assert.ok(bar, 'the findings bar is drawn for the changed bar');
    assert.equal(bar.textContent, 'findings 2 of 5', 'the page draws the engine counts, three findings notwithstanding');
  } finally {
    second.unmount();
  }
});

test('the Waiting for you list draws a seeLive row as See live, with one Seen live button and not as ready to release', async () => {
  const page = await mount(stubSource(fixture('findings.json')).source);
  try {
    const rows = page.$$('[data-role="waiting-row"][data-kind="seeLive"]');
    assert.equal(rows.length, 1, 'one seeLive waiting row');
    const row = rows[0];
    assert.equal(row.getAttribute('data-finding'), 'f2', 'the row names finding f2');
    assert.equal(row.textContent, 'See live: the label is wrong (28j 1)Seen live', 'its text: the row words, then the one Seen live button');
    const buttons = row.querySelectorAll('button');
    assert.equal(buttons.length, 1, 'it holds exactly one button');
    assert.equal(buttons[0].textContent, 'Seen live', 'the button reads Seen live');
    assert.ok(!row.textContent.includes('ready to release'), 'it is not drawn as ready to release');
  } finally {
    page.unmount();
  }
});

test('a stage whose findings is an empty array draws no finding elements and no findings bar', async () => {
  const page = await mount(stubSource(fixture('marked-two.json')).source);
  try {
    const stages = page.$$('[data-role="stage-row"]');
    assert.ok(stages.length > 0, 'the stage rows are drawn');
    for (const row of stages) {
      assert.equal(row.querySelectorAll('[data-role="finding"]').length, 0, 'no finding elements');
      assert.equal(row.querySelector('[data-role="findings-bar"]'), null, 'no findings bar');
    }
  } finally {
    page.unmount();
  }
});

test('an older snapshot whose stages lack findings and findingsBar still draws the stage as before', async () => {
  const copy = fixture('findings.json');
  for (const sprint of copy.sprints) {
    for (const stage of sprint.stages) {
      delete stage.recordFindings;
      delete stage.findingsBar;
    }
  }
  const page = await mount(stubSource(copy).source);
  try {
    const row = page.$('[data-role="stage-row"]');
    assert.ok(row, 'the stage row is drawn');
    assert.equal(row.querySelectorAll('[data-role="finding"]').length, 0, 'no finding elements');
    assert.equal(row.querySelector('[data-role="findings-bar"]'), null, 'no findings bar');
    // R1.2's stage row draws the stage id and carries the title as its mouseover
    assert.equal(row.querySelector('[data-role="stage-id"]')?.getAttribute('title'), 'The button works', 'the stage title is drawn');
  } finally {
    page.unmount();
  }
});
