// The project page's found sprints, its header menu, and the imported-not-seen-run reading of a done stage, drawn from the snapshot alone.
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

/** Renders the page with the props given (onCommand and onOpen default to no-ops). */
async function shown(snapshot, props = {}) {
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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** A stage of the complete shape the engine sends, with the given bar. */
function stageOf(id, bar) {
  return {
    id, order: 1, title: `Stage ${id}`, origin: '', checkpoint: '', mark: false,
    release: { advice: false, reason: '', choice: null, row: false },
    bar, running: false, plans: [], audit: null,
  };
}

import { importedState } from './imported-state.mjs';
test('the found sprint 28k draws its raw, spec and plan documents in that order, each with one Open, and Open of the spec calls onOpen once with the full path only', async () => {
  const snapshot = importedState();
  const found = snapshot.notInTheRecordYet.sprints.find(s => s.name === '28k');
  const opened = [];
  let commands = 0;
  const v = await shown(snapshot, { onOpen: (path) => opened.push(path), onCommand: () => { commands += 1; } });
  try {
    const row = v.$$('[data-role="found-sprint"]')[0];
    const items = [...row.querySelectorAll('[data-role="found-document"]')];
    assert.equal(items.length, 3, 'three found-document elements');
    assert.deepEqual(items.map(li => li.getAttribute('data-document')), ['raw', 'spec', 'plan']);
    assert.deepEqual(items.map(li => li.textContent.replace(/\s*Open$/, '')), ['raw spec: raw.md', 'spec: spec.md', 'plan: plan.md']);
    for (const li of items) {
      assert.equal(li.querySelectorAll('[data-role="open-found-document"]').length, 1, 'each has one Open');
    }
    const specOpen = items[1].querySelector('[data-role="open-found-document"]');
    act(() => specOpen.click());
    assert.equal(opened.length, 1, 'onOpen called once');
    assert.equal(opened[0], found.documents.spec, 'onOpen called with the full spec path');
    assert.equal(commands, 0, 'no command sent');
  } finally { v.dispose(); }
});

test('the found sprint 28l draws exactly one found-document, the raw one, and a found sprint with all documents empty draws its list with no item', async () => {
  const snapshot = importedState();
  const v = await shown(snapshot);
  try {
    const rows = v.$$('[data-role="found-sprint"]');
    const row28l = rows[1];
    const items = [...row28l.querySelectorAll('[data-role="found-document"]')];
    assert.equal(items.length, 1, 'one found-document');
    assert.equal(items[0].getAttribute('data-document'), 'raw');
  } finally { v.dispose(); }

  const empty = importedState();
  empty.notInTheRecordYet.sprints = [{
    name: '28m',
    documents: { raw: '', brainstorm: '', spec: '', plan: '', design: '' },
    stageCount: 0, progress: { passed: 0, entered: 0 }, unread: [], phases: [], unplaced: [], deliverables: [],
  }];
  empty.notInTheRecordYet.count = 1;
  const none = await shown(empty);
  try {
    const list = none.$('[data-role="found-documents"]');
    assert.ok(list, 'the found-documents list is drawn');
    assert.equal(list.querySelectorAll('[data-role="found-document"]').length, 0, 'the list holds no item');
  } finally { none.dispose(); }
});

test('the progress of a found sprint reads passed of entered steps (P19)', async () => {
  const snapshot = importedState();
  const v = await shown(snapshot);
  try {
    const rows = v.$$('[data-role="found-sprint"]');
    const spans = (row) => [...row.querySelectorAll(':scope > span')].map(s => s.textContent);
    assert.ok(spans(rows[0]).includes('1 of 4 steps'), `28k reads "1 of 4 steps": ${spans(rows[0]).join(' | ')}`);
    assert.ok(spans(rows[1]).includes('0 of 0 steps'), `28l reads "0 of 0 steps": ${spans(rows[1]).join(' | ')}`);
  } finally { v.dispose(); }
});

test('the header menu is not drawn with no release word bound: no Import existing sprints… and no Release… in it (P3)', async () => {
  const snapshot = importedState();
  assert.equal(snapshot.releaseWordBindsTo, null, 'the fixture binds no release word');
  const v = await shown(snapshot);
  try {
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header menu');
    assert.ok(v.$('[data-role="menu-release"]') === null, 'no Release… entry');
    assert.ok(v.$('[data-role="menu-import-existing"]') === null, 'no Import existing sprints… entry');
  } finally { v.dispose(); }
});

test('with a release word bound the header still draws no menu (P3)', async () => {
  const snapshot = structuredClone(fixture('release-waiting.json'));
  snapshot.releaseWordBindsTo = { sprint: '28j', stage: '3' };
  const v = await shown(snapshot);
  try {
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header menu');
    assert.equal(v.$$('[data-role="header"] button').some(b => b.textContent === 'Release…' || b.textContent === 'Import existing sprints…'), false);
  } finally { v.dispose(); }
});

test('a done stage of an imported sprint reads imported, not seen run; a stage not done, or of an open sprint, does not', async () => {
  const snapshot = importedState();
  const imported = snapshot.sprints.find(s => s.name === '28h');
  const open = snapshot.sprints.find(s => s.name === '28i');
  assert.equal(imported.standing, 'imported', 'the fixture imports 28h');
  assert.equal(open.standing, 'open', 'the fixture holds 28i open');
  imported.stages = [
    stageOf('1', { passed: 2, entered: 2 }),
    stageOf('2', { passed: 1, entered: 2 }),
    stageOf('3', { passed: 0, entered: 0 }),
    stageOf('4', { passed: 0, entered: 0 }),
  ];
  open.stages = [stageOf('1', { passed: 2, entered: 2 })];
  snapshot.closed = [{ sprint: '28h', stage: '3' }];
  const v = await shown(snapshot);
  try {
    const row = (sprint, id) => v.$(`[data-role="sprint"][data-sprint="${sprint}"] [data-role="stage-row"][data-stage-id="${id}"]`);
    const reads = (sprint, id) => row(sprint, id).querySelector('[data-role="imported-not-seen-run"]') !== null;
    assert.equal(reads('28h', '1'), true, 'imported, done by passed === entered');
    assert.equal(row('28h', '1').querySelector('[data-role="imported-not-seen-run"]').textContent, 'imported, not seen run');
    assert.equal(reads('28h', '2'), false, 'imported, not done (1 of 2) and not closed');
    assert.equal(reads('28h', '3'), true, 'imported, listed in closed with a 0 of 0 bar');
    assert.equal(reads('28h', '4'), false, 'imported, 0 of 0 and not listed in closed: not done');
    assert.equal(reads('28i', '1'), false, 'an open sprint with a done stage does not read it');
  } finally { v.dispose(); }
});
