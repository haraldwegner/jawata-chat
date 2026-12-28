// A right-click on a stage row opens that row's own row menu: the same entries, drawn once, not a second list.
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
const stagesOf = (snapshot) => snapshot.sprints.flatMap(s => s.stages);

/** Draws ProjectView with the given props; the callbacks record what they are handed. */
async function shown(snapshot, extra = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const sent = { prompts: [], commands: [] };
  const props = {
    snapshot,
    onCommand: (command) => { sent.commands.push(command); },
    onOpen: () => {},
    onChooseFile: async () => null,
    ...extra,
  };
  await act(async () => { root.render(createElement(ProjectView, props)); });
  return {
    container,
    sent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const rowOf = (view, id) => view.$(`[data-role="stage-row"][data-stage-id="${id}"]`);
const menuOf = (row) => row.querySelector('[data-role="row-menu"]');

/** Dispatches a contextmenu event the way a right-click does; returns the event so its default can be read. */
function rightClick(view, element) {
  const event = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  act(() => { element.dispatchEvent(event); });
  return event;
}

test('a right-click on a stage title opens that row menu and prevents the browser menu', async () => {
  const snapshot = fixture('marked-two.json');
  const first = stagesOf(snapshot)[0];
  const view = await shown(snapshot);
  try {
    const row = rowOf(view, first.id);
    const title = row.querySelector('[data-role="stage-title"]');
    const event = rightClick(view, title);
    assert.equal(menuOf(row).open, true, 'the row menu of the right-clicked row is open');
    assert.equal(event.defaultPrevented, true, 'the browser menu is cancelled');
  } finally { view.dispose(); }
});

test('after a right-click the row still holds one row menu and one remove-stage button, and the other rows stay closed', async () => {
  const snapshot = fixture('marked-two.json');
  const stages = stagesOf(snapshot);
  const first = stages[0];
  const view = await shown(snapshot);
  try {
    rightClick(view, rowOf(view, first.id).querySelector('[data-role="stage-title"]'));
    const row = rowOf(view, first.id);
    assert.equal(row.querySelectorAll('[data-role="row-menu"]').length, 1, 'one row menu in the row');
    assert.equal(row.querySelectorAll('[data-role="remove-stage"]').length, 1, 'one remove-stage button in the row');
    for (const other of stages.slice(1)) {
      assert.equal(menuOf(rowOf(view, other.id)).open, false, `the row menu of stage ${other.id} stays closed`);
    }
  } finally { view.dispose(); }
});

test('a right-click on the mark checkbox leaves the row menu closed and is not default-prevented', async () => {
  const snapshot = fixture('marked-two.json');
  const first = stagesOf(snapshot)[0];
  const view = await shown(snapshot);
  try {
    const row = rowOf(view, first.id);
    const mark = row.querySelector('[data-role="mark"]');
    const event = rightClick(view, mark);
    assert.equal(menuOf(row).open, false, 'the row menu stays closed');
    assert.equal(event.defaultPrevented, false, 'the browser menu is not cancelled over an input');
  } finally { view.dispose(); }
});

test('a second right-click on the same row leaves its menu open', async () => {
  const snapshot = fixture('marked-two.json');
  const first = stagesOf(snapshot)[0];
  const view = await shown(snapshot);
  try {
    const title = rowOf(view, first.id).querySelector('[data-role="stage-title"]');
    rightClick(view, title);
    rightClick(view, title);
    assert.equal(menuOf(rowOf(view, first.id)).open, true, 'the menu is still open after the second right-click');
  } finally { view.dispose(); }
});

test('the entries of a right-clicked row menu are the same as those of a row menu opened by its summary', async () => {
  const snapshot = fixture('marked-two.json');
  const stages = stagesOf(snapshot);
  const sameState = (a, b) => a.checkpoint === '' && b.checkpoint === '' && a.release.row === b.release.row
    && a.plans.length === b.plans.length;
  let pair = null;
  for (let i = 0; i < stages.length && !pair; i++) {
    for (let j = i + 1; j < stages.length && !pair; j++) {
      if (sameState(stages[i], stages[j])) pair = [stages[i], stages[j]];
    }
  }
  assert.ok(pair, 'the fixture holds two stage rows with the same state');
  const [right, clicked] = pair;
  const view = await shown(snapshot);
  try {
    rightClick(view, rowOf(view, right.id).querySelector('[data-role="stage-title"]'));
    const roles = (row) => menuOf(row).querySelectorAll('button');
    const rightRoles = [...roles(rowOf(view, right.id))].map(b => b.dataset.role).sort();
    const summary = menuOf(rowOf(view, clicked.id)).querySelector('summary');
    act(() => { summary.click(); });
    assert.equal(menuOf(rowOf(view, clicked.id)).open, true, 'the summary click opens the other row menu');
    const clickedRoles = [...roles(rowOf(view, clicked.id))].map(b => b.dataset.role).sort();
    assert.deepEqual(rightRoles, clickedRoles, 'the same entries in both menus');
  } finally { view.dispose(); }
});
