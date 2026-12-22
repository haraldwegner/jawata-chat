// A stage row is one line: mark box, id, title, checkpoint mark, bar, state words and a release mark; everything else sits in the row's menu.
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

const STATES = ['empty.json', 'marked-two.json', 'marked-three.json', 'stages-28h-bugfixes.json', 'release-waiting.json', 'single-paused.json'];
// The element children a stage line may hold: the mark box (a label), and the roles the line draws; the row menu and an open question are left out.
const LINE_ROLES = new Set(['stage-id', 'stage-title', 'no-plan', 'checkpoint-mark', 'checkpoint-audit', 'bar', 'imported-not-seen-run', 'running', 'release-mark', 'row-menu', 'question']);

test('in every stage row of every fixture the line holds only the mark box and the line roles', async () => {
  for (const name of STATES) {
    const { source } = stubSource(fixture(name));
    const view = await mount(source);
    try {
      for (const row of view.$$('[data-role="stage-row"]')) {
        for (const child of [...row.children]) {
          if (child.tagName === 'LABEL') { continue; }
          const role = child.getAttribute('data-role');
          assert.ok(LINE_ROLES.has(role), `${name}: a stage line holds ${child.tagName} ${role ?? '(no role)'}`);
        }
      }
    } finally { view.unmount(); }
  }
});

test('a stage row holds the engine sentence noPlan exactly when the stage has one, and no page text of its own', async () => {
  let withSentence = 0;
  for (const name of STATES) {
    const snapshot = fixture(name);
    const stages = new Map();
    for (const sprint of snapshot.sprints ?? []) {
      for (const stage of sprint.stages ?? []) {
        if (!stages.has(stage.id)) { stages.set(stage.id, stage); }
      }
    }
    const { source } = stubSource(snapshot);
    const view = await mount(source);
    try {
      for (const row of view.$$('[data-role="stage-row"]')) {
        const stage = stages.get(row.getAttribute('data-stage-id'));
        const holders = row.querySelectorAll('[data-role="no-plan"]');
        if (typeof stage?.noPlan === 'string' && stage.noPlan !== '') {
          withSentence += 1;
          assert.equal(holders.length, 1, `${name}: stage ${stage.id} holds one no-plan element`);
          assert.equal(holders[0].textContent, stage.noPlan, `${name}: stage ${stage.id} shows the engine sentence exactly`);
        } else {
          assert.equal(holders.length, 0, `${name}: stage ${stage?.id} with no sentence holds no no-plan element`);
        }
      }
    } finally { view.unmount(); }
  }
  assert.ok(withSentence > 0, 'a fixture stage row carries a noPlan sentence');
});

test('the page text contains neither release: yes nor release: no', async () => {
  for (const name of STATES) {
    const { source } = stubSource(fixture(name));
    const view = await mount(source);
    try {
      assert.doesNotMatch(view.text(), /release: (yes|no)/, `${name} shows the release word`);
    } finally { view.unmount(); }
  }
});

test('a stage with a release of its own has a release mark and its menu holds No release and no Gets a release', async () => {
  const { source } = stubSource(fixture('marked-two.json'));
  const view = await mount(source);
  try {
    const marked = view.$$('[data-role="stage-row"]').filter(row => row.querySelector('[data-role="release-mark"]'));
    assert.ok(marked.length > 0, 'marked-two holds a stage with a release of its own');
    for (const row of marked) {
      const menu = row.querySelector('[data-role="row-menu"]');
      assert.ok(menu.querySelector('[data-role="release-no"]'), 'the menu holds No release');
      assert.equal(menu.querySelector('[data-role="release-yes"]'), null, 'the menu holds no Gets a release');
    }
  } finally { view.unmount(); }
});

test('a stage without a release of its own has no release mark and its menu holds Gets a release', async () => {
  const { source } = stubSource(fixture('marked-two.json'));
  const view = await mount(source);
  try {
    const plain = view.$$('[data-role="stage-row"]').filter(row => !row.querySelector('[data-role="release-mark"]'));
    assert.ok(plain.length > 0, 'marked-two holds a stage without a release of its own');
    for (const row of plain) {
      const menu = row.querySelector('[data-role="row-menu"]');
      assert.ok(menu.querySelector('[data-role="release-yes"]'), 'the menu holds Gets a release');
      assert.equal(menu.querySelector('[data-role="release-no"]'), null, 'the menu holds no No release');
    }
  } finally { view.unmount(); }
});

test('a click on Gets a release in the menu sends release_yes once with the sprint and the stage', async () => {
  const snapshot = fixture('marked-two.json');
  const { source, state } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const row = view.$$('[data-role="stage-row"]').find(r => !r.querySelector('[data-role="release-mark"]'));
    const id = row.getAttribute('data-stage-id');
    await view.click(row.querySelector('[data-role="release-yes"]'));
    const sent = state.commands.filter(c => c.name === 'release_yes');
    assert.equal(sent.length, 1, 'release_yes is sent once');
    assert.deepEqual(sent[0].arguments, { sprint: '28j', stage: id });
  } finally { view.unmount(); }
});

test('a stage with two plans has two Close plan buttons in its menu, and a click opens that plan question in the row and sends nothing', async () => {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  const stage = sprint.stages.find(s => s.id === '1');
  stage.plans = [{ id: 'p1', name: 'plan one', passed: 0, entered: 1 }, { id: 'p2', name: 'plan two', passed: 0, entered: 1 }];
  const { source, state } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const row = view.$('[data-role="stage-row"][data-stage-id="1"]');
    const menu = row.querySelector('[data-role="row-menu"]');
    const buttons = [...menu.querySelectorAll('[data-role="close-plan"]')];
    assert.deepEqual(buttons.map(b => b.textContent), ['Close plan plan one', 'Close plan plan two']);
    await view.click(buttons[0]);
    assert.ok(row.querySelector('[data-role="question"]'), 'the question opens in the stage row');
    assert.equal(state.commands.length, 0, 'the click sends nothing');
    await view.click(row.querySelector('[data-role="confirm-question"]'));
    assert.equal(state.commands.filter(c => c.name === 'close_plan').length, 1, 'Confirm sends close_plan once');
  } finally { view.unmount(); }
});

test('the mark box, the bar, the checkpoint mark, running and imported-not-seen-run carry their mouseovers', async () => {
  let checkpoints = 0;
  let bars = 0;
  for (const name of STATES) {
    const { source } = stubSource(fixture(name));
    const view = await mount(source);
    try {
      for (const label of view.$$('[data-role="stage-row"] label')) {
        assert.equal(label.getAttribute('title'), 'Marked stages are worked, in order, when you press Run. The work stops at every step that is yours.', `${name}: the mark box`);
      }
      for (const bar of view.$$('[data-role="bar"]')) {
        bars += 1;
        assert.match(bar.getAttribute('title'), /^\d+ of \d+ checks passed$/, `${name}: the bar reads checks passed`);
      }
      for (const mark of view.$$('[data-role="checkpoint-mark"]')) {
        checkpoints += 1;
        assert.equal(mark.getAttribute('title'), `Ends in checkpoint ${mark.textContent.replace('◆ ', '')}: audited before its release.`, `${name}: the checkpoint mark`);
      }
      for (const running of view.$$('[data-role="running"]')) {
        assert.equal(running.getAttribute('title'), 'An agent is working on this stage now.', `${name}: running`);
      }
      for (const imported of view.$$('[data-role="imported-not-seen-run"]')) {
        assert.equal(imported.getAttribute('title'), "Read from the plan's files at import. jawata did not see these checks run.", `${name}: imported, not seen run`);
      }
    } finally { view.unmount(); }
  }
  assert.ok(checkpoints > 0, 'a fixture shows a checkpoint mark');
  assert.ok(bars > 0, 'a fixture shows a bar');
});

test('the row menu of a marked stage holds no Run the marked stages', async () => {
  const { source } = stubSource(fixture('marked-two.json'));
  const view = await mount(source);
  try {
    assert.ok(view.$$('[data-role="stage-row"]').length > 0, 'a marked stage row is drawn');
    assert.equal(view.$$('[data-role="row-run-marked"]').length, 0, 'no row-run-marked is drawn');
    for (const menu of view.$$('[data-role="row-menu"]')) {
      assert.ok(!menu.textContent.includes('Run the marked stages'), 'no row menu holds Run the marked stages');
    }
  } finally { view.unmount(); }
});
