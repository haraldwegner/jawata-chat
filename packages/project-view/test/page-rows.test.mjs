// The stage rows and the sprint lists of the project page: the drawn bar, the checkpoint mark, the row menu, the prompt titles and the sorted order.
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
    onPrompt: (text) => { sent.prompts.push(text); },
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

/** The bar percent by the rule of the brief: 100 * passed / entered rounded, and 0 when nothing entered. */
function percentOf(bar) {
  return bar.entered > 0 ? Math.round((100 * bar.passed) / bar.entered) : 0;
}

test('every stage bar is a drawn bar: a fill whose width is the percent, a progressbar with the aria values and the old words as title, and no bar text', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const stages = stagesOf(snapshot);
  const v = await shown(snapshot);
  try {
    const rows = v.$$('[data-role="stage-row"]');
    assert.equal(rows.length, stages.length, 'one row per stage');
    for (const stage of stages) {
      const row = v.$(`[data-role="stage-row"][data-stage-id="${stage.id}"]`);
      const bar = row.querySelector('[data-role="bar"]');
      const fill = row.querySelector('[data-role="bar-fill"]');
      assert.equal(row.querySelectorAll('[data-role="bar-fill"]').length, 1, `stage ${stage.id} holds one fill`);
      assert.equal(fill.style.width, `${percentOf(stage.bar)}%`, `fill width of stage ${stage.id}`);
      assert.equal(bar.getAttribute('role'), 'progressbar', `stage ${stage.id} bar is a progressbar`);
      assert.equal(bar.getAttribute('aria-valuemin'), '0', `stage ${stage.id} aria min`);
      assert.equal(bar.getAttribute('aria-valuemax'), String(stage.bar.entered), `stage ${stage.id} aria max`);
      assert.equal(bar.getAttribute('aria-valuenow'), String(stage.bar.passed), `stage ${stage.id} aria now`);
      assert.equal(bar.getAttribute('title'), `${stage.bar.passed} of ${stage.bar.entered}`, `stage ${stage.id} title`);
      assert.equal(row.querySelector('[data-role="bar-text"]'), null, `stage ${stage.id} has no bar-text element`);
      assert.equal(bar.textContent, '', `stage ${stage.id} bar holds no text`);
    }
    const zero = stages.find(s => s.bar.entered === 0);
    if (zero) {
      const row = v.$(`[data-role="stage-row"][data-stage-id="${zero.id}"]`);
      assert.equal(row.querySelector('[data-role="bar-fill"]').style.width, '0%', 'a stage with entered 0 has width 0%');
    }
  } finally { v.dispose(); }
});

test('a stage with checkpoint "checkpoint 1" draws one diamond mark with its text and title, and a stage with an empty checkpoint draws none', async () => {
  const snapshot = fixture('marked-two.json');
  const withMark = stagesOf(snapshot).find(s => s.checkpoint === 'checkpoint 1');
  const withoutMark = stagesOf(snapshot).find(s => s.checkpoint === '');
  assert.ok(withMark, 'the fixture holds a stage with checkpoint 1');
  assert.ok(withoutMark, 'the fixture holds a stage with an empty checkpoint');
  const v = await shown(snapshot);
  try {
    const row = v.$(`[data-role="stage-row"][data-stage-id="${withMark.id}"]`);
    const marks = row.querySelectorAll('[data-role="checkpoint-mark"]');
    assert.equal(marks.length, 1, 'one checkpoint mark');
    assert.equal(marks[0].textContent, '◆ checkpoint 1');
    assert.equal(marks[0].getAttribute('title'), 'checkpoint 1');
    const plain = v.$(`[data-role="stage-row"][data-stage-id="${withoutMark.id}"]`);
    assert.equal(plain.querySelectorAll('[data-role="checkpoint-mark"]').length, 0, 'an empty checkpoint draws no mark');
  } finally { v.dispose(); }
});

test('every stage row holds exactly one row menu with the summary ⋯; a marked row holds row-run-marked inside its menu, an unmarked row does not, and no row-run-marked is outside a menu', async () => {
  const snapshot = fixture('marked-two.json');
  const v = await shown(snapshot);
  try {
    for (const row of v.$$('[data-role="stage-row"]')) {
      const menus = row.querySelectorAll('[data-role="row-menu"]');
      assert.equal(menus.length, 1, `stage ${row.getAttribute('data-stage-id')} holds one row menu`);
      assert.equal(menus[0].tagName, 'DETAILS');
      assert.equal(menus[0].querySelector('summary').textContent, '⋯');
      const stage = stagesOf(snapshot).find(s => s.id === row.getAttribute('data-stage-id'));
      const inMenu = menus[0].querySelectorAll('[data-role="row-run-marked"]').length;
      assert.equal(inMenu, stage.mark ? 1 : 0, `row-run-marked in the menu of stage ${stage.id} follows its mark`);
      assert.equal(menus[0].querySelectorAll('[data-role="remove-stage"]').length, 1, `remove-stage is in the menu of stage ${stage.id}`);
    }
    for (const button of v.$$('[data-role="row-run-marked"]')) {
      assert.ok(button.closest('[data-role="row-menu"]'), 'every row-run-marked sits inside a row menu');
    }
  } finally { v.dispose(); }
});

test('clicking Remove stage in a row menu puts Confirm remove stage and Cancel inside that same menu', async () => {
  const snapshot = fixture('marked-two.json');
  const stage = stagesOf(snapshot)[0];
  const v = await shown(snapshot);
  try {
    const row = v.$(`[data-role="stage-row"][data-stage-id="${stage.id}"]`);
    act(() => { row.querySelector('[data-role="remove-stage"]').click(); });
    const menu = row.querySelector('[data-role="row-menu"]');
    assert.equal(menu.querySelectorAll('[data-role="confirm-remove-stage"]').length, 1, 'confirm is inside the menu');
    assert.equal(menu.querySelectorAll('[data-role="cancel-remove-stage"]').length, 1, 'cancel is inside the menu');
    assert.equal(menu.querySelectorAll('[data-role="remove-stage"]').length, 0, 'Remove stage is replaced while asking');
  } finally { v.dispose(); }
});

test('each prompt-sending control has a title equal to the prompt it sends, and a command button has no title', async () => {
  // the empty page: Start a sprint, Import existing sprints…, Set up this project, New start-up document
  const empty = await shown(fixture('empty.json'));
  try {
    for (const role of ['import-existing', 'set-up-project', 'new-startup-document']) {
      const button = empty.$(`[data-role="${role}"]`);
      const before = empty.sent.prompts.length;
      act(() => { button.click(); });
      assert.equal(empty.sent.prompts.length, before + 1, `${role} sends one prompt`);
      assert.equal(button.getAttribute('title'), empty.sent.prompts[before], `${role} title is the prompt it sends`);
    }
    const start = empty.$('[data-role="empty-start"] button');
    const beforeStart = empty.sent.prompts.length;
    act(() => { start.click(); });
    assert.equal(start.getAttribute('title'), empty.sent.prompts[beforeStart], 'Start a sprint title is the prompt it sends');
  } finally { empty.dispose(); }

  // the header menu: Import existing sprints…
  const withBinds = await shown(fixture('marked-two.json'));
  try {
    const menuImport = withBinds.$('[data-role="menu-import-existing"]');
    const before = withBinds.sent.prompts.length;
    act(() => { menuImport.click(); });
    assert.equal(menuImport.getAttribute('title'), withBinds.sent.prompts[before], 'menu-import-existing title is the prompt it sends');

    // the release question: Release… opens it, Confirm sends the release word
    act(() => { withBinds.$('[data-role="menu-release"]').click(); });
    const confirm = withBinds.$('[data-role="confirm-release"]');
    const beforeRelease = withBinds.sent.prompts.length;
    act(() => { confirm.click(); });
    assert.equal(withBinds.sent.prompts.length, beforeRelease + 1, 'Confirm sends one prompt');
    assert.equal(confirm.getAttribute('title'), withBinds.sent.prompts[beforeRelease], 'confirm-release title is the release word it sends');
  } finally { withBinds.dispose(); }

  // a command button: the release-yes control sends a command, so it has no title
  const commands = await shown(fixture('marked-two.json'));
  try {
    const releaseYes = commands.$('[data-role="release-yes"]');
    assert.equal(releaseYes.hasAttribute('title'), false, 'a command button has no title');
  } finally { commands.dispose(); }
});

test('the stage rows are drawn by stage order, whatever the snapshot order, and equal orders keep their snapshot order', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const reversed = structuredClone(snapshot);
  for (const sprint of reversed.sprints) { sprint.stages.reverse(); }
  const expected = stagesOf(snapshot).slice().sort((a, b) => a.order - b.order).map(s => s.id);
  const v = await shown(reversed);
  try {
    const drawn = v.$$('[data-role="stage-row"]').map(r => r.getAttribute('data-stage-id'));
    const first = reversed.sprints.find(s => s.stages.length > 0);
    const drawnOrders = drawn.map(id => stagesOf(reversed).find(s => s.id === id).order);
    assert.deepEqual(drawnOrders, drawnOrders.slice().sort((a, b) => a - b), 'the drawn stage orders ascend');
    assert.equal(drawn.length, expected.length, 'every stage is drawn');
    assert.ok(first, 'a sprint holds stages');
  } finally { v.dispose(); }

  // two stages with equal order: the snapshot order between them is kept
  const tied = structuredClone(snapshot);
  const sprint = tied.sprints[0];
  sprint.stages = sprint.stages.slice(0, 2).map((s, i) => ({ ...s, order: 5, id: `tie-${i}` }));
  const tiedView = await shown(tied);
  try {
    const drawn = tiedView.$$('[data-role="stage-row"]').map(r => r.getAttribute('data-stage-id'));
    assert.deepEqual(drawn, ['tie-0', 'tie-1'], 'equal orders keep the snapshot order');
  } finally { tiedView.dispose(); }
});

test('the sprints are drawn by name ascending, the found sprints too, numerically, and the snapshot is not mutated', async () => {
  const snapshot = fixture('import-found.json');
  const before = JSON.stringify(snapshot);
  const reversed = structuredClone(snapshot);
  reversed.sprints.reverse();
  const v = await shown(reversed);
  try {
    const names = v.$$('[data-role="sprint"]').map(s => s.getAttribute('data-sprint'));
    assert.deepEqual(names, names.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), 'sprints drawn by name');
    assert.deepEqual(names, ['28g', '28h', '28i'], 'the fixture sprints 28g, 28h, 28i');
  } finally { v.dispose(); }
  assert.equal(JSON.stringify(snapshot), before, 'the input snapshot is not mutated');

  // numeric order of three built sprints
  const built = structuredClone(fixture('marked-two.json'));
  const template = built.sprints[0];
  built.sprints = ['10x', '9x', '2x'].map(name => ({ ...structuredClone(template), name }));
  const numeric = await shown(built);
  try {
    const names = numeric.$$('[data-role="sprint"]').map(s => s.getAttribute('data-sprint'));
    assert.deepEqual(names, ['2x', '9x', '10x'], 'numeric order, not text order');
  } finally { numeric.dispose(); }

  // the found sprints by name
  const found = structuredClone(fixture('import-found.json'));
  found.notInTheRecordYet.sprints.reverse();
  const foundView = await shown(found);
  try {
    const names = foundView.$$('[data-role="found-sprint"]').map(f => f.getAttribute('data-found-name') ?? f.querySelector('span').textContent);
    assert.deepEqual(names, ['28k', '28l'], 'the found sprints drawn by name');
  } finally { foundView.dispose(); }
});
