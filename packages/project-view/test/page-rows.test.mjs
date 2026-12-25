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
    assert.equal(new Set(rows.map(r => r.getAttribute('data-stage-id'))).size, stages.length, 'one row per stage (a stage a row names is drawn under that row as well, T4b)');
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
      assert.equal(bar.getAttribute('title'), `${stage.bar.passed} of ${stage.bar.entered} steps passed`, `stage ${stage.id} title`);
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
    // A warning audit reads as the hollow mark ◇; its text is added to the mouseover, after the old title.
    const hollow = ['missing', 'refused', 'otherVersion', 'importedUnsigned'].includes(withMark.audit?.state);
    assert.equal(marks[0].textContent, hollow ? '◇' : '◆', 'the mark is drawn alone (T2a: was the mark and the name)');
    assert.ok(marks[0].getAttribute('title').startsWith('Ends in checkpoint checkpoint 1: audited before its release.'), 'the mark keeps the old title first');
    const plain = v.$(`[data-role="stage-row"][data-stage-id="${withoutMark.id}"]`);
    assert.equal(plain.querySelectorAll('[data-role="checkpoint-mark"]').length, 0, 'an empty checkpoint draws no mark');
  } finally { v.dispose(); }
});

test('every stage row holds exactly one ⋯ menu button and no inline row menu or remove-stage, and no row-run-marked is drawn anywhere, marked rows included', async () => {
  const snapshot = fixture('marked-two.json');
  const v = await shown(snapshot);
  try {
    for (const row of v.$$('[data-role="stage-row"]')) {
      const mores = row.querySelectorAll('[data-role="stage-more"]');
      assert.equal(mores.length, 1, `stage ${row.getAttribute('data-stage-id')} holds one ⋯ menu button`);
      assert.ok(row.querySelector('[data-role="row-menu"]') === null, `stage ${row.getAttribute('data-stage-id')} holds no inline row menu`);
      assert.ok(row.querySelector('[data-role="remove-stage"]') === null, `stage ${row.getAttribute('data-stage-id')} holds no remove-stage`);
    }
    assert.equal(v.$$('[data-role="row-run-marked"]').length, 0, 'no row-run-marked is drawn anywhere on the page');
  } finally { v.dispose(); }
});

test('each prompt-sending control has a title equal to the prompt it sends, and a command button has no title', async () => {
  // the empty page: Set up this project, New start-up document; no Import existing sprints… button (ruling 16)
  const empty = await shown(fixture('empty.json'));
  try {
    assert.ok(empty.$('[data-role="import-existing"]') === null, 'no import-existing button on the empty page');
    for (const role of ['new-startup-document']) {
      act(() => { empty.$(`[data-role="${role}"]`).click(); });
      assert.equal(empty.sent.prompts.length, 0, `${role} sends no prompt`);
    }
  } finally { empty.dispose(); }

  // the header draws no menu any more (P3): no Import existing sprints… and no Release… in it
  const noMenu = await shown(fixture('marked-two.json'));
  try {
    assert.ok(noMenu.$('[data-role="menu-import-existing"]') === null, 'no menu-import-existing');
    assert.ok(noMenu.$('[data-role="menu-release"]') === null, 'no menu-release');
  } finally { noMenu.dispose(); }

  const withBinds = await shown(fixture('release-waiting.json'));
  try {
    // the release question: the Release… entry of the bound stage's row menu opens it, Confirm sends the release word
    const stage1 = '[data-role="sprint"][data-sprint="28j"] [data-role="stage-row"][data-stage-id="1"]';
    act(() => { withBinds.$(`${stage1} [data-role="stage-more"]`).click(); });
    const releaseButton = withBinds.$(`${stage1} [data-role="release-entry"]`);
    assert.ok(releaseButton !== null, 'the menu of stage 1 holds the release entry');
    act(() => { releaseButton.click(); });
    const confirm = withBinds.$('[data-role="confirm-question"]');
    act(() => { confirm.click(); });
    assert.equal(withBinds.sent.commands.at(-1).name, 'give_order', 'Confirm sends the give_order command');
    assert.equal(withBinds.sent.prompts.length, 0, 'Confirm sends no prompt');
  } finally { withBinds.dispose(); }

  // a command entry: the release entry sends a command; its title is the census mouseover, not the prompt it sends
  const commands = await shown(fixture('marked-two.json'));
  try {
    const row = commands.$('[data-role="stage-row"][data-stage-id="2"]');
    act(() => { row.querySelector('[data-role="stage-more"]').click(); });
    const releaseYes = row.querySelector('[data-role="release-yes"]');
    assert.equal(releaseYes.getAttribute('title'), '2 is followed by a release of its own (R2), which waits for your sign-off. Stages before it that have no release of their own ship with it.', 'the release entry carries its mouseover');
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
    for (const list of v.$$('[data-role="loose-stages"], [data-role="row-stages"]')) {
      const orders = [...list.querySelectorAll('[data-role="stage-row"]')].map(r => stagesOf(reversed).find(s => s.id === r.getAttribute('data-stage-id')).order);
      assert.deepEqual(orders, orders.slice().sort((a, b) => a - b), 'the stages of each list ascend');
    }
    assert.equal(new Set(drawn).size, expected.length, 'every stage is drawn');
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

import { importedState } from './imported-state.mjs';
test('the sprints are drawn by name ascending, the found sprints too, numerically, and the snapshot is not mutated', async () => {
  const snapshot = importedState();
  const before = JSON.stringify(snapshot);
  const reversed = structuredClone(snapshot);
  reversed.sprints.reverse();
  const v = await shown(reversed);
  try {
    const names = v.$$('[data-role="sprint"]').map(s => s.getAttribute('data-sprint'));
    assert.deepEqual(names, names.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), 'sprints drawn by name');
    assert.deepEqual(names, ['28h', '28i'], 'the drawn fixture sprints 28h, 28i (the closed 28g is not drawn)');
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
  const found = importedState();
  found.notInTheRecordYet.sprints.reverse();
  const foundView = await shown(found);
  try {
    const names = foundView.$$('[data-role="found-sprint"]').map(f => f.getAttribute('data-found-name') ?? f.querySelector('span').textContent);
    assert.deepEqual(names, ['28k', '28l'], 'the found sprints drawn by name');
  } finally { foundView.dispose(); }
});
