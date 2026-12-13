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
    assert.deepEqual(rows.map(r => r.getAttribute('data-stage-id')), expectedIds);
    rows.forEach((row, i) => {
      const bar = stages[i].bar;
      // the bar is drawn: its fill width is the percent, and the words passed of entered are its title only
      const percent = bar.entered > 0 ? Math.round((100 * bar.passed) / bar.entered) : 0;
      assert.equal(row.querySelector('[data-role="bar-fill"]').style.width, `${percent}%`, `drawn bar of stage ${stages[i].id}`);
      assert.equal(row.querySelector('[data-role="bar"]').getAttribute('title'), `${bar.passed} of ${bar.entered}`, `bar title of stage ${stages[i].id}`);
    });
    // not published with a folder: the header line is the kept-on-this-machine line, and the folder segment is not drawn
    const folderSegment = snapshot.plansFolder.split('/').pop();
    assert.equal(v.$('[data-role="header-line"]').textContent, '⚠ Plans are kept on this machine only.');
    assert.doesNotMatch(v.$('[data-role="header-line"]').textContent, new RegExp(folderSegment));
  } finally { v.dispose(); }
});

test('with two marked stages the top action reads Run the marked stages (2), each marked row has the row menu entry, and an unmarked row has none', async () => {
  const snapshot = fixture('marked-two.json');
  const marked = stagesOf(snapshot).filter(s => s.mark);
  assert.equal(marked.length, 2, 'the fixture marks two stages');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="run-marked"]').textContent, 'Run the marked stages (2)');
    for (const stage of marked) {
      const row = v.$(`[data-role="stage-row"][data-stage-id="${stage.id}"]`);
      assert.equal(row.querySelectorAll('[data-role="row-run-marked"]').length, 1, `marked stage ${stage.id} has the menu entry`);
      assert.equal(row.querySelector('[data-role="row-run-marked"]').textContent, 'Run the marked stages (2)');
    }
    const unmarked = stagesOf(snapshot).find(s => !s.mark);
    const row = v.$(`[data-role="stage-row"][data-stage-id="${unmarked.id}"]`);
    assert.equal(row.querySelectorAll('[data-role="row-run-marked"]').length, 0, 'an unmarked stage has no menu entry');
  } finally { v.dispose(); }
});

test('with three marked stages the top action reads Run the marked stages (3)', async () => {
  const snapshot = fixture('marked-three.json');
  assert.equal(stagesOf(snapshot).filter(s => s.mark).length, 3, 'the fixture marks three stages');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="run-marked"]').textContent, 'Run the marked stages (3)');
  } finally { v.dispose(); }
});

test('an empty record shows the empty start, and no top action and no stage row', async () => {
  const snapshot = fixture('empty.json');
  assert.equal(snapshot.sprints.length, 0, 'the fixture holds no sprint');
  const v = await shown(snapshot);
  try {
    assert.match(v.$('[data-role="empty-start"]').textContent, /No sprints yet\./);
    assert.equal(v.$('[data-role="empty-start"] button').textContent, 'Start a sprint');
    assert.equal(v.$('[data-role="run-marked"]'), null);
    assert.equal(v.$$('[data-role="stage-row"]').length, 0);
  } finally { v.dispose(); }
});

test('the empty page draws Start a sprint, Import existing sprints… and New start-up document', async () => {
  const v = await shown(fixture('empty.json'));
  try {
    const labels = v.$$('[data-role="empty-start"] button').map(b => b.textContent);
    assert.deepEqual(labels, ['Start a sprint', 'Import existing sprints…', 'Set up this project', 'New start-up document']);
    assert.ok(v.$('[data-role="import-existing"]'));
    assert.ok(v.$('[data-role="new-startup-document"]'));
  } finally { v.dispose(); }
});

test('Choose plans folder… is drawn with a null plans folder and a chooser, not with a path, and not without a chooser', async () => {
  const nullFolder = structuredClone(fixture('empty.json'));
  nullFolder.plansFolder = null;
  const chooser = async () => null;
  const drawn = async (snapshot, onChoosePlansFolder) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => { root.render(createElement(ProjectView, { snapshot, onChoosePlansFolder, onCommand() {}, onPrompt() {}, onOpen() {} })); });
    const found = container.querySelector('[data-role="choose-plans-folder"]');
    act(() => root.unmount()); container.remove();
    return found !== null;
  };
  assert.equal(await drawn(nullFolder, chooser), true, 'null plans folder and a chooser: drawn');
  assert.equal(await drawn(fixture('empty.json'), chooser), false, 'a plans folder path: not drawn');
  assert.equal(await drawn(nullFolder, undefined), false, 'no chooser given: not drawn');
});

test('with a waiting release the Waiting for you list holds its row, and the stage row shows release: yes', async () => {
  const snapshot = fixture('release-waiting.json');
  assert.ok(snapshot.waitingForYou.length >= 1, 'the fixture holds a waiting row');
  const waiting = snapshot.waitingForYou[0];
  const v = await shown(snapshot);
  try {
    const items = v.$$('[data-role="waiting-row"]');
    assert.equal(items.length, snapshot.waitingForYou.length);
    assert.match(items[0].textContent, new RegExp(`${waiting.sprint}.*${waiting.stage}.*ready to release`));
    const row = v.$(`[data-role="stage-row"][data-stage-id="${waiting.stage}"]`);
    assert.equal(row.querySelector('[data-role="release"]').textContent, 'release: yes');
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

test('the import-found fixture draws two found-sprint rows with their stage counts and progress, and 28l shows Could not read: raw.md', async () => {
  const v = await shown(fixture('import-found.json'));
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

test('the import-found sprints: the closed 28g is greyed and holds no button, 28h has Close sprint, Sign off import and Add audit from file…, 28i has Close sprint and Add audit from file… and no Sign off import', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectView, { snapshot: fixture('import-found.json'), onCommand() {}, onPrompt() {}, onOpen() {}, onChooseFile: async () => null })); });
  const v = { $: (s) => container.querySelector(s), dispose: () => { act(() => root.unmount()); container.remove(); } };
  try {
    const closed = v.$('[data-role="sprint"][data-sprint="28g"]');
    assert.equal(closed.getAttribute('data-standing'), 'closed');
    assert.ok(Number(closed.style.opacity) < 1, 'the closed sprint is greyed');
    assert.equal(closed.querySelectorAll('button').length, 0, 'no button of any kind');
    const imported = v.$('[data-role="sprint"][data-sprint="28h"]');
    for (const role of ['close-sprint', 'sign-import-sprint', 'add-audit-from-file']) { assert.ok(imported.querySelector(`[data-role="${role}"]`), `28h has ${role}`); }
    const open = v.$('[data-role="sprint"][data-sprint="28i"]');
    assert.ok(open.querySelector('[data-role="close-sprint"]'));
    assert.ok(open.querySelector('[data-role="add-audit-from-file"]'));
    assert.equal(open.querySelector('[data-role="sign-import-sprint"]'), null);
  } finally { v.dispose(); }
});

test('the audit rows show the imported file, the unsigned state and the hire audit', async () => {
  const v = await shown(fixture('import-found.json'));
  try {
    const text = v.container.textContent;
    assert.match(text, /imported from R1-spec-audit\.md, not run by the engine/);
    assert.match(text, /imported, not yet signed/);
    assert.match(text, /audited by a hire/);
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
