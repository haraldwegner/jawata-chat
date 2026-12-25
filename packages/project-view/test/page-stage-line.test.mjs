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
// The ids of the stages of a snapshot that have a release of their own: the release mark is gone from the row, the menu words stay.
function releaseIds(snapshot) {
  return new Set((snapshot.sprints ?? []).flatMap(s => s.stages ?? []).filter(st => st.release?.row).map(st => st.id));
}

// The element children a stage line may hold: the mark box (a label), and the roles the line draws; the row menu and an open question are left out.
const LINE_ROLES = new Set(['stage-id', 'stage-title', 'no-plan', 'checkpoint-mark', 'checkpoint-audit', 'bar', 'bar-count', 'imported-not-seen-run', 'running', 'release-mark', 'row-menu-wrap', 'mark-state', 'done-state', 'question']);

test('in every stage row of every fixture the line holds only the mark box and the line roles', async () => {
  for (const name of STATES) {
    const { source } = stubSource(fixture(name));
    const view = await mount(source);
    try {
      for (const row of view.$$('[data-role="stage-row"]')) {
        // T2a: the line is one div inside the row (T1), and its unnamed cell spans hold the named children.
        const line = row.children.length === 1 && row.children[0].tagName === 'DIV' ? row.children[0] : row;
        const items = [...line.children].flatMap(c => (c.getAttribute('data-role') === null && c.tagName === 'SPAN' ? [...c.children] : [c]));
        for (const child of items) {
          if (child.tagName === 'LABEL') { continue; }
          const role = child.getAttribute('data-role');
          assert.ok(LINE_ROLES.has(role), `${name}: a stage line holds ${child.tagName} ${role ?? '(no role)'}`);
        }
      }
    } finally { view.unmount(); }
  }
});

test('a stage row draws no no-plan element, and its text does not hold the engine sentence', async () => {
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
          assert.equal(holders.length, 0, `${name}: stage ${stage.id} draws no no-plan element`);
          assert.ok(!row.textContent.includes(stage.noPlan), `${name}: stage ${stage.id} row text does not hold the sentence`);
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

test('a stage with a release of its own has its menu holding both release entries, Gets a release marked as current (T2a: was No release only)', async () => {
  const { source } = stubSource(fixture('marked-two.json'));
  const view = await mount(source);
  try {
    const withRelease = releaseIds(fixture('marked-two.json'));
    const marked = view.$$('[data-role="stage-row"]').filter(row => withRelease.has(row.getAttribute('data-stage-id')));
    assert.ok(marked.length > 0, 'marked-two holds a stage with a release of its own');
    for (const row of marked) {
      await view.click(row.querySelector('[data-role="stage-more"]'));
      const menu = row.querySelector('[data-role="stage-menu"]');
      assert.ok(menu.querySelector('[data-role="release-no"]'), 'the menu holds No release');
      assert.equal(menu.querySelector('[data-role="release-yes"]')?.dataset.current, 'true', 'the menu marks Gets a release as current');
    }
  } finally { view.unmount(); }
});

test('a stage without a release of its own has its menu holding both release entries, No release marked as current (T2a: was Gets a release only)', async () => {
  const { source } = stubSource(fixture('marked-two.json'));
  const view = await mount(source);
  try {
    const withRelease = releaseIds(fixture('marked-two.json'));
    const plain = view.$$('[data-role="stage-row"]').filter(row => !withRelease.has(row.getAttribute('data-stage-id')));
    assert.ok(plain.length > 0, 'marked-two holds a stage without a release of its own');
    for (const row of plain) {
      await view.click(row.querySelector('[data-role="stage-more"]'));
      const menu = row.querySelector('[data-role="stage-menu"]');
      assert.ok(menu.querySelector('[data-role="release-yes"]'), 'the menu holds Gets a release');
      assert.equal(menu.querySelector('[data-role="release-no"]')?.dataset.current, 'true', 'the menu marks No release as current');
    }
  } finally { view.unmount(); }
});

test('a click on Gets a release in the menu sends release_yes once with the sprint and the stage', async () => {
  const snapshot = fixture('marked-two.json');
  const { source, state } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const withRelease = releaseIds(snapshot);
    const row = view.$$('[data-role="stage-row"]').find(r => !withRelease.has(r.getAttribute('data-stage-id')));
    const id = row.getAttribute('data-stage-id');
    await view.click(row.querySelector('[data-role="stage-more"]'));
    await view.click(row.querySelector('[data-role="release-yes"]'));
    const sent = state.commands.filter(c => c.name === 'release_yes');
    assert.equal(sent.length, 1, 'release_yes is sent once');
    assert.deepEqual(sent[0].arguments, { sprint: '28j', stage: id });
  } finally { view.unmount(); }
});

test('the mark box, the bar, the checkpoint mark and running carry their mouseovers; no imported-not-seen-run element is drawn', async () => {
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
        assert.match(bar.getAttribute('title'), /^\d+ of \d+ steps passed(\. Read from the plan's files at import\. jawata did not see these checks run\.)?$/, `${name}: the bar reads steps passed`);
      }
      for (const mark of view.$$('[data-role="checkpoint-mark"]')) {
        checkpoints += 1;
        assert.match(mark.textContent, /^[◆◇]$/, `${name}: the checkpoint mark is drawn alone (T2a: was the mark and the name)`);
        assert.ok(mark.getAttribute('title').startsWith('Ends in checkpoint '), `${name}: the checkpoint mark names the checkpoint in its mouseover`);
      }
      const single = fixture(name).run?.mode === 'single';
      for (const running of view.$$('[data-role="running"]')) {
        assert.equal(running.getAttribute('title'), single ? 'Single: main works alone and hires only reviewers and, on your release word, the release manager.' : 'An agent is working on this stage now.', `${name}: running`);
      }
      assert.equal(view.$$('[data-role="imported-not-seen-run"]').length, 0, `${name}: no imported-not-seen-run element`);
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
