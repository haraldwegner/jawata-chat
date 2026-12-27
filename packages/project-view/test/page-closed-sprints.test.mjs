// M19 (R1.2-3, task 1): the closed sprints draw under one folded line after the open sprints; a closed sprint is never a sprint section.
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

const { ProjectView } = await import('../dist/index.js');
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

const FOLD_TITLE = 'Sprints that are closed. Unfold to open their documents.';
const OPEN_TITLE = 'Opens the sprint document in the editor.';

function closedOf(open, name) {
  return { ...structuredClone(open), name, standing: 'closed' };
}

async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    rerender: async (next) => {
      await act(async () => {
        root.render(createElement(ProjectView, { snapshot: next, onCommand() {}, onOpen() {}, ...props }));
      });
    },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the closed-startup-missing record folds its closed sprint 28c under one Closed (1) line, and unfolding it shows 28c', async () => {
  const v = await drawWith(fixture('closed-startup-missing.json'));
  try {
    const fold = v.$('button[data-role="fold-closed"]');
    assert.ok(fold, 'the Closed line is drawn');
    assert.equal(fold.textContent, '▸ Closed (1)', 'the folded line reads Closed (1)');
    const list = v.$('ul[data-role="closed-sprints"]');
    assert.equal(list.hidden, true, 'the list of closed sprints is folded');
    await act(async () => { fold.click(); });
    assert.equal(v.$('button[data-role="fold-closed"]').textContent, '▾ Closed (1)', 'unfolded, the line reads Closed (1) with the open mark');
    assert.equal(v.$('ul[data-role="closed-sprints"]').hidden, false, 'the list of closed sprints is unfolded');
    assert.equal(v.$$('li[data-role="closed-sprint"][data-sprint="28c"]').length, 1, 'the closed sprint 28c is listed');
    assert.equal(v.$$('li[data-role="closed-sprint"][data-sprint="28n"]').length, 0, 'the open sprint 28n is not listed as closed');
  } finally { v.dispose(); }
});

test('M19 (1): two open and three closed sprints draw two sprint sections, one folded Closed (3) line, and no closed name in a sprint section', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const open = snapshot.sprints[0];
  snapshot.sprints = [open, { ...structuredClone(open), name: 'open-two', standing: 'open' },
    closedOf(open, 'closed-a'), closedOf(open, 'closed-b'), closedOf(open, 'closed-c')];
  const v = await drawWith(snapshot);
  try {
    const sections = v.$$('section[data-role="sprint"]');
    assert.equal(sections.length, 2, 'exactly the two open sprints draw a section');
    const folds = v.$$('button[data-role="fold-closed"]');
    assert.equal(folds.length, 1, 'exactly one fold-closed button');
    assert.equal(folds[0].textContent, '▸ Closed (3)', 'the folded line reads Closed (3)');
    assert.equal(folds[0].getAttribute('title'), FOLD_TITLE, 'the fold has the title');
    const list = v.$('ul[data-role="closed-sprints"]');
    assert.ok(list !== null, 'the closed-sprints list is in the page');
    assert.ok(list.hasAttribute('hidden'), 'the closed-sprints list is hidden while folded');
    for (const name of ['closed-a', 'closed-b', 'closed-c']) {
      assert.ok(sections.every(s => !s.textContent.includes(name)), `${name} is not inside a sprint section`);
    }
  } finally { v.dispose(); }
});

test('M19 (2): a click opens the closed list in name order, and a second click folds it again', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const open = snapshot.sprints[0];
  snapshot.sprints = [open, closedOf(open, 'closed-c'), closedOf(open, 'closed-a'), closedOf(open, 'closed-b')];
  const v = await drawWith(snapshot);
  try {
    const fold = v.$('button[data-role="fold-closed"]');
    await act(async () => { fold.click(); });
    assert.equal(v.$('button[data-role="fold-closed"]').textContent, '▾ Closed (3)', 'open reads Closed (3) with the open mark');
    assert.equal(v.$('button[data-role="fold-closed"]').getAttribute('aria-expanded'), 'true', 'aria-expanded is true when open');
    const list = v.$('ul[data-role="closed-sprints"]');
    assert.ok(!list.hasAttribute('hidden'), 'the closed list is shown when open');
    const items = v.$$('li[data-role="closed-sprint"]').map(li => li.getAttribute('data-sprint'));
    assert.deepEqual(items, ['closed-a', 'closed-b', 'closed-c'], 'three closed items in name order');
    await act(async () => { v.$('button[data-role="fold-closed"]').click(); });
    assert.equal(v.$('button[data-role="fold-closed"]').textContent, '▸ Closed (3)', 'the second click folds it again');
    assert.ok(v.$('ul[data-role="closed-sprints"]').hasAttribute('hidden'), 'the list is hidden again');
  } finally { v.dispose(); }
});

test('M19 (3): a closed SPEC document draws one closed-document span whose menu opens the document once; an empty step draws none', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const open = snapshot.sprints[0];
  const step = open.documentSteps[0];
  const closed = closedOf(open, 'closed-a');
  closed.documentSteps = [
    { ...structuredClone(step), documentStep: 'SPEC', document: '/plans/closed-a/spec.md' },
    { ...structuredClone(step), documentStep: 'PLAN', document: '' },
  ];
  snapshot.sprints = [open, closed];
  const calls = [];
  const v = await drawWith(snapshot, { onOpen: (path) => calls.push(path) });
  try {
    await act(async () => { v.$('button[data-role="fold-closed"]').click(); });
    const spans = v.$$('span[data-role="closed-document"]');
    assert.equal(spans.length, 1, 'only the SPEC step with a path draws a closed-document span');
    assert.equal(spans[0].getAttribute('data-phase'), 'SPEC', 'the span carries its step');
    assert.equal(spans[0].firstChild.textContent, 'spec · spec.md', 'the span reads the step word and the file name');
    await act(async () => { v.$('button[data-role="closed-document-more"]').click(); });
    const menus = v.$$('[data-role="closed-document-menu"]');
    assert.equal(menus.length, 1, 'one closed-document menu opens');
    const entry = v.$('button[data-role="closed-doc-open-entry"]');
    assert.ok(entry !== null, 'the menu holds the Open the document entry');
    assert.equal(entry.textContent, 'Open the document', 'the entry reads Open the document');
    assert.equal(entry.getAttribute('title'), OPEN_TITLE, 'the entry carries its title');
    await act(async () => { entry.click(); });
    assert.deepEqual(calls, ['/plans/closed-a/spec.md'], 'onOpen is called once with the document path');
  } finally { v.dispose(); }
});

test('M19 (4): with no closed sprint, no fold-closed and no closed-sprints are drawn', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const v = await drawWith(snapshot);
  try {
    assert.ok(v.$('button[data-role="fold-closed"]') === null, 'no fold-closed button when no sprint is closed');
    assert.ok(v.$('ul[data-role="closed-sprints"]') === null, 'no closed-sprints list when no sprint is closed');
  } finally { v.dispose(); }
});

test('M19 (5): the fold stays open when a new snapshot arrives', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const open = snapshot.sprints[0];
  snapshot.sprints = [open, closedOf(open, 'closed-a')];
  const v = await drawWith(snapshot);
  try {
    await act(async () => { v.$('button[data-role="fold-closed"]').click(); });
    assert.equal(v.$('button[data-role="fold-closed"]').textContent, '▾ Closed (1)', 'the fold is open before the new snapshot');
    const next = structuredClone(snapshot);
    await v.rerender(next);
    assert.equal(v.$('button[data-role="fold-closed"]').textContent, '▾ Closed (1)', 'the fold stays open after a new snapshot object');
    assert.ok(!v.$('ul[data-role="closed-sprints"]').hasAttribute('hidden'), 'the list stays shown');
  } finally { v.dispose(); }
});
