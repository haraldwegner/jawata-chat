// T2a (28i R1.2-3 round 2): the stage row's words. A finished stage reads "done"; a bar's mouseover reads "steps passed";
// the checkpoint mark is the mark alone and its mouseover names the checkpoint; a running stage's mouseover says who works by the
// run's mode; the row menu offers both release entries with the current one marked.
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
  const state = { snapshot, commands: [], listeners: new Set() };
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
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// The first stage of the first sprint that has one: its row is the one the tests read.
function firstStage(snapshot) {
  return snapshot.sprints.find(s => (s.stages ?? []).length > 0).stages[0];
}
function rowOf(view, id) {
  return view.$$('[data-role="stage-row"]').find(r => r.dataset.stageId === id);
}

test('T2a: a finished stage (4 of 4, no mark, not running) draws the state word done', async () => {
  const snapshot = fixture('marked-two.json');
  const st = firstStage(snapshot);
  Object.assign(st, { mark: false, running: false, bar: { ...st.bar, entered: 4, passed: 4 } });
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const row = rowOf(view, st.id);
    assert.ok(row, `the row of stage ${st.id} is drawn`);
    assert.equal(row.querySelector('[data-role="done-state"]')?.textContent, 'done', 'the finished stage reads done');
  } finally { view.unmount(); }
});

test('T2a: a marked stage that is not running reads to do and no done', async () => {
  const snapshot = fixture('marked-two.json');
  const st = firstStage(snapshot);
  Object.assign(st, { mark: true, running: false });
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const row = rowOf(view, st.id);
    assert.equal(row.querySelector('[data-role="mark-state"]')?.textContent, 'to do', 'the marked stage reads to do');
    assert.equal(row.querySelector('[data-role="done-state"]'), null, 'a stage to do does not read done');
  } finally { view.unmount(); }
});

test('T2a: a bar mouseover reads "2 of 6 steps passed" and no longer says checks', async () => {
  const snapshot = fixture('marked-two.json');
  const st = firstStage(snapshot);
  Object.assign(st, { mark: false, running: false, bar: { ...st.bar, entered: 6, passed: 2 } });
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const title = rowOf(view, st.id).querySelector('[data-role="bar"]').getAttribute('title');
    assert.ok(title.startsWith('2 of 6 steps passed'), `the bar reads "2 of 6 steps passed": ${title}`);
    assert.ok(!title.includes('checks'), `the bar no longer says checks: ${title}`);
  } finally { view.unmount(); }
});

test('T2a: the checkpoint mark is the mark alone and its mouseover names the checkpoint', async () => {
  const snapshot = fixture('marked-two.json');
  const st = firstStage(snapshot);
  Object.assign(st, { checkpoint: 'C1', audit: undefined });
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const mark = rowOf(view, st.id).querySelector('[data-role="checkpoint-mark"]');
    assert.ok(mark, 'the row holds a checkpoint mark');
    assert.equal(mark.textContent, '◆', 'the mark is drawn alone');
    assert.ok(mark.getAttribute('title').includes('Ends in checkpoint C1'), 'the mouseover names the checkpoint');
  } finally { view.unmount(); }
});

for (const mode of ['single', 'team']) {
  test(`T2a: a running stage's mouseover says who works in ${mode} mode`, async () => {
    const snapshot = fixture('marked-two.json');
    const st = firstStage(snapshot);
    Object.assign(st, { mark: false, running: true });
    snapshot.run = { ...snapshot.run, mode };
    const { source } = stubSource(snapshot);
    const view = await mount(source);
    try {
      const title = rowOf(view, st.id).querySelector('[data-role="running"]').getAttribute('title');
      if (mode === 'single') {
        assert.equal(title, 'Single: main works alone and hires only reviewers and, on your release word, the release manager.', 'in Single the mouseover says main works alone');
      } else {
        assert.equal(title, 'An agent is working on this stage now.', 'in Team the mouseover keeps the Team words');
      }
    } finally { view.unmount(); }
  });
}

for (const [hasRelease, current] of [[true, 'release-yes'], [false, 'release-no']]) {
  test(`T2a: the stage menu offers both release entries and marks ${current} as current when release.row is ${hasRelease}`, async () => {
    const snapshot = fixture('marked-two.json');
    const st = firstStage(snapshot);
    Object.assign(st, { release: { ...st.release, row: hasRelease } });
    const { source } = stubSource(snapshot);
    const view = await mount(source);
    try {
      const row = rowOf(view, st.id);
      await view.click(row.querySelector('[data-role="stage-more"]'));
      const menu = rowOf(view, st.id).querySelector('[data-role="stage-menu"]');
      assert.ok(menu, 'the menu is open');
      assert.ok(menu.querySelector('[data-role="release-yes"]'), 'the menu offers Gets a release');
      assert.ok(menu.querySelector('[data-role="release-no"]'), 'the menu offers No release');
      const marked = [...menu.querySelectorAll('[data-current="true"]')].map(b => b.dataset.role);
      assert.deepStrictEqual(marked, [current], 'the current entry is the one marked');
    } finally { view.unmount(); }
  });
}
