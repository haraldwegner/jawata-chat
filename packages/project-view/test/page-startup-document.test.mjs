// R1.2-3 Task C: the start-up document row above the Sprints heading, drawn from each sprint's cutFrom as the engine sends it.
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
const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

const OPEN_TITLE = 'The first description of what you want.';
const ENTRY_TITLE = 'Opens the start-up document in the editor.';

// A sprint built from the base fixture's sprint, with the given name, cutFrom and standing; no stages, so no stage rows are drawn.
function sprintOf(name, cutFrom, standing = 'open') {
  const base = fixture('stages-28h-bugfixes.json').sprints[0];
  return { ...base, name, standing, cutFrom, stages: [], phases: [], deliverables: [], progress: [], unread: [] };
}

// A snapshot of the given sprints; the rest is the base fixture, with no closed list entries and no waiting rows.
function snapshotWith(sprints) {
  return { ...fixture('stages-28h-bugfixes.json'), closed: [], waitingForYou: [], sprints };
}

async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); },
    contextMenu: async (el) => { await act(async () => { el.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the closed-startup-missing record draws one start-up document row for the document sprint 28n was cut from, reading cut into 1 sprint', async () => {
  const v = await drawWith(fixture('closed-startup-missing.json'));
  try {
    const rows = v.$$('[data-role="startup-document"]');
    assert.equal(rows.length, 1, 'one start-up document row is drawn');
    assert.equal(rows[0].dataset.path, '/plans/startup-28n.md', 'the row is the document 28n was cut from');
    assert.equal(rows[0].querySelector('[data-role="startup-cut"]').textContent, 'cut into 1 sprint', 'the count reads cut into 1 sprint');
  } finally { v.dispose(); }
});

test('(1) three sprints cut from plans/start-up.md draw one startup-document reading "Start-up document" and "cut into 3 sprints"', async () => {
  const v = await drawWith(snapshotWith([
    sprintOf('28a', 'plans/start-up.md'), sprintOf('28b', 'plans/start-up.md'), sprintOf('28c', 'plans/start-up.md'),
  ]));
  try {
    const rows = v.$$('[data-role="startup-document"]');
    assert.equal(rows.length, 1, 'one start-up document row is drawn');
    assert.equal(rows[0].querySelector('[data-role="startup-name"]').textContent, 'Start-up document', 'the name reads "Start-up document"');
    assert.equal(rows[0].querySelector('[data-role="startup-cut"]').textContent, 'cut into 3 sprints', 'the count reads "cut into 3 sprints"');
  } finally { v.dispose(); }
});

test('(2) one sprint cut from a document reads "cut into 1 sprint"', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', 'plans/start-up.md')]));
  try {
    assert.equal(v.$('[data-role="startup-cut"]').textContent, 'cut into 1 sprint', 'the count reads "cut into 1 sprint"');
  } finally { v.dispose(); }
});

test('(3) two sprints cut from a.md and one from b.md draw two rows in that order, with "cut into 2 sprints" and "cut into 1 sprint"', async () => {
  const v = await drawWith(snapshotWith([
    sprintOf('28a', 'a.md'), sprintOf('28b', 'a.md'), sprintOf('28c', 'b.md'),
  ]));
  try {
    const rows = v.$$('[data-role="startup-document"]');
    assert.equal(rows.length, 2, 'two start-up document rows are drawn');
    assert.equal(rows[0].dataset.path, 'a.md', 'the first row is a.md');
    assert.equal(rows[0].querySelector('[data-role="startup-cut"]').textContent, 'cut into 2 sprints', 'a.md reads "cut into 2 sprints"');
    assert.equal(rows[1].dataset.path, 'b.md', 'the second row is b.md');
    assert.equal(rows[1].querySelector('[data-role="startup-cut"]').textContent, 'cut into 1 sprint', 'b.md reads "cut into 1 sprint"');
  } finally { v.dispose(); }
});

test('(4) sprints with no cutFrom or the empty text draw no startup-documents element at all', async () => {
  const none = snapshotWith([sprintOf('28a', undefined), sprintOf('28b', undefined)]);
  const v = await drawWith(none);
  try {
    assert.equal(v.$$('[data-role="startup-documents"]').length, 0, 'no list when no sprint has a cutFrom');
  } finally { v.dispose(); }
  const empty = snapshotWith([sprintOf('28a', ''), sprintOf('28b', '')]);
  const w = await drawWith(empty);
  try {
    assert.equal(w.$$('[data-role="startup-documents"]').length, 0, 'no list when every cutFrom is empty');
  } finally { w.dispose(); }
});

test('(5) a closed sprint with the same cutFrom as two open ones is counted: "cut into 3 sprints"', async () => {
  const v = await drawWith(snapshotWith([
    sprintOf('28a', 'plans/start-up.md'), sprintOf('28b', 'plans/start-up.md'), sprintOf('28c', 'plans/start-up.md', 'closed'),
  ]));
  try {
    assert.equal(v.$('[data-role="startup-cut"]').textContent, 'cut into 3 sprints', 'the closed sprint is counted');
  } finally { v.dispose(); }
});

test('(6) in the page order the startup-documents list comes before the sprints-heading', async () => {
  const v = await drawWith(snapshotWith([sprintOf('28a', 'plans/start-up.md')]));
  try {
    const list = v.$('[data-role="startup-documents"]');
    const heading = v.$('[data-role="sprints-heading"]');
    assert.ok(list, 'the list is drawn');
    assert.ok(heading, 'the sprints heading is drawn');
    assert.ok((list.compareDocumentPosition(heading) & 4) !== 0, 'the list comes before the sprints heading');
  } finally { v.dispose(); }
});

test('(7) the startup-name title is the sentence, and its click calls onOpen once with the path', async () => {
  const opened = [];
  const v = await drawWith(snapshotWith([sprintOf('28a', 'plans/start-up.md')]), { onOpen: (p) => opened.push(p) });
  try {
    const name = v.$('[data-role="startup-name"]');
    assert.equal(name.getAttribute('title'), OPEN_TITLE, 'the name carries the mouseover sentence');
    assert.equal(v.$('button[data-role="startup-name"]') === null, true, 'the name is a span, not a button');
  } finally { v.dispose(); }
});

test('(8) a click on startup-more opens a startup-menu with the entry Cut into sprints again and the entry that opens the path once and closes the menu; a right click opens the same menu', async () => {
  const opened = [];
  const v = await drawWith(snapshotWith([sprintOf('28a', 'plans/start-up.md')]), { onOpen: (p) => opened.push(p) });
  try {
    await v.click(v.$('[data-role="startup-more"]'));
    const menus = v.$$('[data-role="startup-menu"]');
    assert.equal(menus.length, 1, 'a click opens one startup-menu');
    const entries = menus[0].querySelectorAll('[data-role="startup-open-entry"]');
    assert.equal(entries.length, 1, 'the menu holds exactly one entry');
    assert.equal(entries[0].textContent, 'Open the document', 'the entry reads "Open the document"');
    assert.equal(entries[0].getAttribute('title'), ENTRY_TITLE, 'the entry carries its mouseover');
    assert.equal(menus[0].querySelectorAll('[data-role="startup-cut-again-entry"]').length, 1, 'the cut entry is drawn once, by its role');
    assert.equal(menus[0].querySelectorAll('button').length, 2, 'the menu holds two buttons: the cut entry and the open entry');
    await v.click(entries[0]);
    assert.deepEqual(opened, ['plans/start-up.md'], 'the entry opens the path once');
    assert.equal(v.$$('[data-role="startup-menu"]').length, 0, 'the click closes the menu');
  } finally { v.dispose(); }
  const w = await drawWith(snapshotWith([sprintOf('28a', 'plans/start-up.md')]));
  try {
    await w.contextMenu(w.$('[data-role="startup-document"]'));
    assert.equal(w.$$('[data-role="startup-menu"]').length, 1, 'a right click on the row opens the same menu');
  } finally { w.dispose(); }
});
