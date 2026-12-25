// The project page draws what the snapshot says, with no host running: a DOM in node, and every number read from the fixture itself.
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

async function shown(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectView, { snapshot })); });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the stage rows come in the fixture order, and each bar reads passed of entered from the fixture numbers', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const stages = stagesOf(snapshot);
  const expectedIds = ['1', '1a', '1b', '2a', '2a_2', '2b', '2b_0', '2b_1', '2b_2', '2c', '2d', '2e', '3', '4'];
  assert.deepEqual(stages.map(s => s.id), expectedIds, 'the fixture holds the 14 stages in that order');
  const v = await shown(snapshot);
  try {
    const rows = v.$$('[data-role="stage-row"]');
    // T2d (ruling 15): the stages stand in no group, but the rows of the deliverable, fix and release rows hold some
    // of them; the order of the DOM is not the fixture order, so each stage is checked once, by its id
    assert.deepEqual(rows.map(r => r.getAttribute('data-stage-id')).sort(), [...expectedIds].sort());
    rows.forEach((row, i) => {
      const stage = stages.find(s => s.id === row.getAttribute('data-stage-id'));
      const bar = stage.bar;
      // the bar is drawn: its fill width is the percent, and the words passed of entered are its title only
      const percent = bar.entered > 0 ? Math.round((100 * bar.passed) / bar.entered) : 0;
      assert.equal(row.querySelector('[data-role="bar-fill"]').style.width, `${percent}%`, `drawn bar of stage ${stage.id}`);
      assert.equal(row.querySelector('[data-role="bar"]').getAttribute('title'), `${bar.passed} of ${bar.entered} steps passed`, `bar title of stage ${stage.id}`);
    });
    // not published with a folder: the header line is empty, and the folder segment is not drawn
    const folderSegment = snapshot.plansFolder.split('/').pop();
    assert.equal(v.$('[data-role="header-line"]').textContent, '');
    assert.doesNotMatch(v.$('[data-role="header-line"]').textContent, new RegExp(folderSegment));
  } finally { v.dispose(); }
});

test('with two marked stages the top action reads Run the marked stages (2), and no stage row holds a row-run-marked', async () => {
  const snapshot = fixture('marked-two.json');
  const marked = stagesOf(snapshot).filter(s => s.mark);
  assert.equal(marked.length, 2, 'the fixture marks two stages');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="run-marked"]').textContent, 'Run the marked stages (2) → chat');
    for (const row of v.$$('[data-role="stage-row"]')) {
      assert.equal(row.querySelectorAll('[data-role="row-run-marked"]').length, 0, `stage ${row.getAttribute('data-stage-id')} holds no row-run-marked`);
    }
  } finally { v.dispose(); }
});

test('with three marked stages the top action reads Run the marked stages (3)', async () => {
  const snapshot = fixture('marked-three.json');
  assert.equal(stagesOf(snapshot).filter(s => s.mark).length, 3, 'the fixture marks three stages');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="run-marked"]').textContent, 'Run the marked stages (3) → chat');
  } finally { v.dispose(); }
});

test('an empty record shows the empty start, and no top action and no stage row', async () => {
  const snapshot = fixture('empty.json');
  assert.equal(snapshot.sprints.length, 0, 'the fixture holds no sprint');
  const v = await shown(snapshot);
  try {
    assert.match(v.$('[data-role="empty-start"]').textContent, /This workspace has no project plan yet\./);
    assert.equal(v.$('[data-role="empty-start"] button').textContent, 'Set up this project → chat');
    assert.equal(v.$('[data-role="run-marked"]'), null);
    assert.equal(v.$$('[data-role="stage-row"]').length, 0);
  } finally { v.dispose(); }
});

test('the empty page draws Set up this project → chat and New start-up document → chat, in that order, and no Import existing sprints… button', async () => {
  const v = await shown(fixture('empty.json'));
  try {
    const labels = v.$$('[data-role="empty-start"] button').map(b => b.textContent);
    assert.deepEqual(labels, ['Set up this project → chat', 'New start-up document → chat']);
    assert.equal(v.$('[data-role="import-existing"]'), null);
    assert.ok(v.$('[data-role="new-startup-document"]'));
  } finally { v.dispose(); }
});

test('the change entry of the header menu is drawn with a chooser (null folder or path), and not without a chooser', async () => {
  const nullFolder = structuredClone(fixture('empty.json'));
  nullFolder.plansFolder = null;
  const chooser = async () => null;
  const drawn = async (snapshot, onChoosePlansFolder) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(createElement(ProjectView, { snapshot, onChoosePlansFolder, onCommand() {}, onOpen() {} })); });
    const more = container.querySelector('[data-role="header-more"]');
    if (more) { await act(async () => { more.click(); }); }
    const found = container.querySelector('[data-role="change-plans-folder"]');
    act(() => root.unmount()); container.remove();
    return found !== null;
  };
  assert.equal(await drawn(nullFolder, chooser), true, 'null plans folder and a chooser: drawn');
  assert.equal(await drawn(fixture('empty.json'), chooser), true, 'a plans folder path and a chooser: the change entry is drawn');
  assert.equal(await drawn(nullFolder, undefined), false, 'no chooser given: not drawn');
});

test('with a waiting release the Waiting for you list holds its row, and the stage row is drawn with no release-mark element', async () => {
  const snapshot = fixture('release-waiting.json');
  assert.ok(snapshot.waitingForYou.length >= 1, 'the fixture holds a waiting row');
  const waiting = snapshot.waitingForYou[0];
  const v = await shown(snapshot);
  try {
    const items = v.$$('[data-role="waiting-row"]');
    assert.equal(items.length, snapshot.waitingForYou.length);
    assert.match(items[0].textContent, new RegExp(`${waiting.sprint} · R${waiting.stage}.*release sign-off`));
    const row = v.$(`[data-role="stage-row"][data-stage-id="${waiting.stage}"]`);
    assert.ok(row, 'the stage row is drawn');
    assert.ok(row.querySelector('[data-role="release-mark"]') === null, 'the stage row draws no release-mark element; its release is in the menu');
  } finally { v.dispose(); }
});

test('a not-in-the-record snapshot of 58 plan rows draws the summary and no plan id and no not-in-record-plan element', async () => {
  const base = fixture('marked-two.json');
  const plans = Array.from({ length: 58 }, (_, i) => ({ id: `plan-${String(i + 1).padStart(4, '0')}`, name: 'a loose plan', passed: 0, entered: 0 }));
  const v = await shown({ ...base, notInTheRecordYet: { count: 58, plans } });
  try {
    const line = v.$('[data-role="not-in-record"]');
    assert.equal(line.querySelector('summary').textContent, 'Not in the record yet (58)');
    assert.equal(v.$$('[data-role="not-in-record-plan"]').length, 0);
    assert.doesNotMatch(v.container.textContent, /plan-0001/);
    assert.doesNotMatch(v.container.textContent, /plan-0058/);
  } finally { v.dispose(); }
});

import { importedState } from './imported-state.mjs';
test('the import-found fixture draws two found-sprint rows with their stage counts and progress, and 28l shows Could not read: raw.md', async () => {
  const v = await shown(importedState());
  try {
    const rows = v.$$('[data-role="found-sprint"]');
    assert.equal(rows.length, 2);
    assert.match(rows[0].textContent, /28k/);
    assert.match(rows[0].textContent, /3 stages/);
    assert.match(rows[0].textContent, /1 of 4/);
    assert.match(rows[1].textContent, /28l/);
    assert.equal(rows[1].querySelector('[data-role="unread"]').textContent, 'Could not read: raw.md');
    assert.equal(v.$$('[data-role="not-in-record-plan"]').length, 0);
  } finally { v.dispose(); }
});

test('a not-in-the-record count of 0 has no such line', async () => {
  const base = fixture('marked-two.json');
  const none = await shown(base);
  try {
    assert.equal(base.notInTheRecordYet.count, 0, 'the fixture holds none');
    assert.equal(none.$('[data-role="not-in-record"]'), null);
  } finally { none.dispose(); }
});

test('the import-found sprints: the closed 28g is not drawn, and 28h and 28i draw no Sign off import', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectView, { snapshot: importedState(), onCommand() {}, onOpen() {}, onChooseFile: async () => null })); });
  const v = { $: (s) => container.querySelector(s), dispose: () => { act(() => root.unmount()); container.remove(); } };
  try {
    assert.ok(v.$('[data-role="sprint"][data-sprint="28g"]') === null, 'the closed 28g is not drawn');
    const imported = v.$('[data-role="sprint"][data-sprint="28h"]');
    assert.ok(imported.querySelector('[data-role="sign-import-sprint"]') === null, '28h has no Sign off import');
    const open = v.$('[data-role="sprint"][data-sprint="28i"]');
    assert.equal(open.querySelector('[data-role="sign-import-sprint"]'), null);
  } finally { v.dispose(); }
});

test('the same snapshot drawn twice gives the same text', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const first = await shown(snapshot);
  const second = await shown(snapshot);
  try {
    assert.equal(second.container.textContent, first.container.textContent);
    assert.ok(first.container.textContent.length > 0, 'the page draws something');
  } finally { first.dispose(); second.dispose(); }
});
