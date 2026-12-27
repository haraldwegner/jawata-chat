// T1 (28i R1.2-3 round 4): the layout of the page's rows at side-bar width.
// Lists carry no marker and no number; a stage's state cell and its bar have a gap; names carry their full title;
// the release question sits on its own line and may wrap; no state word, count or bar is cut.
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

const row = (fields) => ({ changedAt: null, changedBy: null, stages: [], ...fields });

/** stages-28h-bugfixes.json whose first sprint holds the four progress rows and the whole of the measure. */
const withRows = () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  snapshot.sprints[0].progress = [
    row({ row: 'deliverable', name: 'The page', passed: 6, total: 10, percent: 60, changedAt: '2026-12-20T10:00:00Z', changedBy: 3, said: '6 of 10 steps; 3 added on 2026-12-20', stages: ['1', '1a'] }),
    row({ row: 'deliverable', name: 'The engine', passed: 2, total: 8, percent: 25, said: '2 of 8 steps', stages: ['1b'] }),
    row({ row: 'fixes', name: 'Fixes', passed: 1, total: 2, percent: 50, said: '1 of 2 steps', stages: ['2a'] }),
    row({ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, said: '0 of 1 steps', stages: ['2b'] }),
  ];
  snapshot.sprints[0].whole = { passed: 9, total: 21, percent: 42, changedAt: '2026-12-20T10:00:00Z', changedBy: 3, said: '9 of 21 steps; 3 added on 2026-12-20' };
  return snapshot;
};

/** Draws the page. The caller disposes it. */
async function drawWith(snapshot, props = {}) {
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
    click: async (target) => { await act(async () => { target.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** The value of one property in the element's own style attribute, '' when it has none. */
const css = (el, prop) => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(el.getAttribute('style') ?? '');
  return m ? m[1].trim() : '';
};
/** The number of em in a length such as 0.5em; 0 when it is not in em. */
const ems = (v) => (v.endsWith('em') ? parseFloat(v) : 0);

/** Opens the release question where the page offers it: the first stage menu that holds Release… . */
async function openReleaseQuestion(v) {
  for (const more of v.$$('[data-role="stage-more"]')) {
    await v.click(more);
    const entry = v.$('[data-role="release-entry"]');
    if (entry) {
      await v.click(entry);
      return v.$('[data-role="question"]') !== null;
    }
    await v.click(more);
  }
  return false;
}

const SNAPSHOTS = () => [withRows(), fixture('release-states.json'), fixture('closed-startup-missing.json')];

test('a list of the page carries no marker and no number', async () => {
  const offenders = [];
  for (const snapshot of SNAPSHOTS()) {
    const v = await drawWith(snapshot);
    for (const list of v.$$('ul, ol')) {
      const name = list.getAttribute('data-role') ?? list.tagName;
      if (!/list-style(?:-type)?\s*:\s*none/.test(list.getAttribute('style') ?? '')) offenders.push(`${name}: no list-style none`);
      if (parseFloat(css(list, 'margin-left') || '0') > 0) offenders.push(`${name}: a left margin draws a number column`);
    }
    v.dispose();
  }
  assert.deepEqual(offenders, []);
});

test('the state cell of a stage row has a gap before its bar', async () => {
  const v = await drawWith(withRows());
  const bars = v.$$('[data-role="stage-row"] [data-role="bar"]');
  assert.ok(bars.length > 0, 'the fixture draws no stage rows');
  const offenders = [];
  for (const bar of bars) {
    const stateCell = bar.previousElementSibling;
    const gap = ems(css(bar, 'margin-left')) >= 0.4 || ems(css(stateCell, 'margin-right')) >= 0.4;
    if (!gap) offenders.push(`stage ${bar.closest('[data-stage-id]')?.getAttribute('data-stage-id')}`);
  }
  v.dispose();
  assert.deepEqual(offenders, []);
});

test('the sprint name, the progress row name and the stage id each carry a title with their text', async () => {
  const v = await drawWith(withRows());
  const offenders = [];
  const sprint = v.$('[data-role="sprint-head"] h2 span');
  if (!sprint || (sprint.getAttribute('title') !== sprint.textContent && sprint.getAttribute('title') !== `Sprint ${sprint.textContent}. Click the name to open its document.`)) offenders.push('sprint name');
  for (const name of v.$$('[data-role="progress-name"]')) {
    if (!name.getAttribute('title') || name.getAttribute('title') !== name.textContent) offenders.push(`progress name ${name.textContent}`);
  }
  for (const id of v.$$('[data-role="stage-id"]')) {
    if (!id.getAttribute('title')) offenders.push(`stage id ${id.textContent}`);
  }
  v.dispose();
  assert.deepEqual(offenders, []);
});

test('the release question is drawn on its own line under the release row, and its root can wrap', async () => {
  const v = await drawWith(fixture('release-states.json'));
  // the release row's own question: its menu's Release… entry (not a stage's)
  // the release word binds to one sprint and stage; open the release menu of the row it names
  let releaseEntry = null;
  for (const more of v.$$('[data-role="release-more"]')) {
    await v.click(more);
    releaseEntry = v.$('[data-role="release-row-release-entry"]');
    if (releaseEntry) break;
    await v.click(more);
  }
  assert.ok(releaseEntry, 'the release row offers no Release… entry');
  await v.click(releaseEntry);
  assert.ok(v.$('[data-role="question"]'), 'the release row\'s question is not drawn');
  const q = v.$('[data-role="question"]');
  const relState = v.$('[data-role="release-state"]');
  assert.ok(relState, 'the release row draws no release state');
  // the release row's flex line: the display:flex element of the row that holds its state word (a release row has no fold button, T2b)
  const line = [...relState.closest('li').querySelectorAll('[style*="display: flex"]')].find(d => d.querySelector('[data-role="release-state"]') !== null);
  assert.ok(line, 'the release row has no flex line with its state word');
  assert.ok(!line.contains(q), 'the question is drawn inside the release row\'s flex line');
  let wraps = false;
  for (let el = q; el && el.tagName !== 'LI'; el = el.parentElement) {
    if (/white-space\s*:\s*normal/.test(el.getAttribute('style') ?? '')) wraps = true;
  }
  v.dispose();
  assert.ok(wraps, 'the question\'s root does not wrap (white-space normal)');
});

test('no state word, count or bar cell is cut: no overflow hidden and no ellipsis on it or its parent cell', async () => {
  const roles = ['sprint-state', 'release-state', 'run-stops-here', 'document-missing', 'mark-state', 'running', 'done-state', 'progress-count', 'bar-count'];
  const offenders = [];
  for (const snapshot of SNAPSHOTS()) {
    const v = await drawWith(snapshot);
    for (const role of roles) {
      for (const el of v.$$(`[data-role="${role}"]`)) {
        for (const target of [el, el.parentElement]) {
          if (/overflow\s*:\s*hidden/.test(target.getAttribute('style') ?? '') || /text-overflow\s*:\s*ellipsis/.test(target.getAttribute('style') ?? '')) {
            offenders.push(`${role} (${el.textContent})`);
          }
        }
      }
    }
    v.dispose();
  }
  assert.deepEqual([...new Set(offenders)], []);
});
