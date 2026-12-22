// The page's sections: a sprint's documents are folded under "Documents (N)" by default, a question open in a document row opens them, and the waiting section comes first.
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

function stubSource(snapshot) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) { state.listeners.add(listener); return () => { state.listeners.delete(listener); }; },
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
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// The sprint section of the named sprint, and its document list and fold button.
const sprintSection = (view, name) => view.$(`[data-role="sprint"][data-sprint="${name}"]`);
const docsButton = (view, name) => sprintSection(view, name).querySelector('[data-role="fold-documents"]');
const docsList = (view, name) => sprintSection(view, name).querySelector('[data-role="phases"]');

test('every document list is hidden by default and its fold button reads ▸ Documents (6) on marked-two', async () => {
  const snapshot = fixture('marked-two.json');
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    for (const sprint of snapshot.sprints) {
      const list = docsList(view, sprint.name);
      assert.ok(list, `the document list of ${sprint.name} is drawn`);
      assert.equal(list.hasAttribute('hidden'), true, `the document list of ${sprint.name} is hidden`);
    }
    assert.equal(docsButton(view, '28j').textContent, '▸ Documents (6)');
    assert.equal(docsButton(view, '28j').getAttribute('aria-expanded'), 'false');
  } finally { view.unmount(); }
});

test('a click on the fold button opens the document list and a second click folds it again', async () => {
  const snapshot = fixture('marked-two.json');
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    await view.click(docsButton(view, '28j'));
    assert.equal(docsList(view, '28j').hasAttribute('hidden'), false);
    assert.equal(docsButton(view, '28j').textContent, '▾ Documents (6)');
    await view.click(docsButton(view, '28j'));
    assert.equal(docsList(view, '28j').hasAttribute('hidden'), true);
    assert.equal(docsButton(view, '28j').textContent, '▸ Documents (6)');
  } finally { view.unmount(); }
});

test('with a question open in a document row the document list is not hidden', async () => {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  sprint.documentSteps = [{ documentStep: 'SPEC', state: 'IN_PROGRESS', document: '/a/b/spec.md', documentMissing: false }];
  snapshot.waitingForYou = [{ kind: 'signOff', sprint: sprint.name, documentStep: 'SPEC' }];
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    await view.click(view.$('[data-role="sign-off"]'));
    assert.equal(docsList(view, '28j').hasAttribute('hidden'), false, 'the list opens for the question in its row');
  } finally { view.unmount(); }
});

test('the waiting section comes before the first sprint section on release-waiting', async () => {
  const { source } = stubSource(fixture('release-waiting.json'));
  const view = await mount(source);
  try {
    const waiting = view.$('[data-role="waiting"]');
    const firstSprint = view.$('[data-role="sprint"]');
    assert.ok(waiting && firstSprint, 'both sections are drawn');
    assert.ok(waiting.compareDocumentPosition(firstSprint) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the waiting section comes first');
  } finally { view.unmount(); }
});

test('the waiting section comes before the first sprint section on marked-two with a waiting row', async () => {
  const snapshot = fixture('marked-two.json');
  snapshot.waitingForYou = [{ kind: 'signOff', sprint: '28j', documentStep: 'SPEC' }];
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const waiting = view.$('[data-role="waiting"]');
    const firstSprint = view.$('[data-role="sprint"]');
    assert.ok(waiting && firstSprint, 'both sections are drawn');
    assert.ok(waiting.compareDocumentPosition(firstSprint) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the waiting section comes first');
  } finally { view.unmount(); }
});

test('the closed section and the not-in-record section come after the sprints', async () => {
  const snapshot = fixture('release-waiting.json');
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const lastSprint = view.$$('[data-role="sprint"]').at(-1);
    const closed = view.$('[data-role="closed"]');
    assert.ok(lastSprint && closed, 'the last sprint and the closed section are drawn');
    assert.ok(lastSprint.compareDocumentPosition(closed) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the closed section comes after the sprints');
    const notInRecord = view.$('[data-role="not-in-record"]');
    if (notInRecord) {
      assert.ok(lastSprint.compareDocumentPosition(notInRecord) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the not-in-record section comes after the sprints');
    }
  } finally { view.unmount(); }
});
