// T6c2 (R1.2-3): a stage bar draws its count beside it, a running bar draws a stripe, and the release progress row marks the run stop.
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

// A snapshot with one open sprint of one stage: the stage is the base fixture's first stage, changed by the patch.
function oneStage(stagePatch, sprintPatch = {}) {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints[0];
  const stage = { ...sprint.stages[0], ...stagePatch };
  return { ...snapshot, closed: [], sprints: [{ ...sprint, name: '28i', standing: 'open', ...sprintPatch, stages: [stage] }] };
}

async function drawWith(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const releaseRow = { row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, stages: ['1'] };
const deliverableRow = { row: 'deliverable', name: 'Deliverables', passed: 0, total: 1, percent: 0, stages: [] };
const RUN_STOP_TITLE = 'A release is never marked: the run stops before it, and it waits for your sign-off.';
// The engine's release entry for sprint 28i, stage 1: runStopsHere says whether the run stops there.
const releaseEntry = (runStopsHere) => ({ sprint: '28i', stage: '1', state: 'waiting', runStopsHere });

test('(1) a stage bar draws its count beside it: "3 of 7", and "0 of 0" when nothing is entered', async () => {
  const v = await drawWith(oneStage({ id: '1', bar: { passed: 3, entered: 7 } }));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row, 'the snapshot draws one stage row');
    const count = row.querySelector('[data-role="bar-count"]');
    assert.ok(count, 'the row draws one bar-count element');
    assert.equal(count.textContent, '3 of 7', 'the bar-count reads "3 of 7"');
  } finally { v.dispose(); }
});

test('(1b) a stage with nothing entered draws bar-count reading "0 of 0"', async () => {
  const v = await drawWith(oneStage({ id: '1', bar: { passed: 0, entered: 0 } }));
  try {
    const count = v.$('[data-role="stage-row"]').querySelector('[data-role="bar-count"]');
    assert.ok(count, 'the row draws one bar-count element');
    assert.equal(count.textContent, '0 of 0', 'the bar-count reads "0 of 0"');
  } finally { v.dispose(); }
});

test('(2) a running stage bar has data-running "true" and a stripe gradient in its bar-fill', async () => {
  const v = await drawWith(oneStage({ id: '1', running: true, bar: { passed: 1, entered: 4 } }));
  try {
    const row = v.$('[data-role="stage-row"]');
    const bar = row.querySelector('[data-role="bar"]');
    assert.equal(bar.getAttribute('data-running'), 'true', 'the running bar carries data-running "true"');
    const fill = row.querySelector('[data-role="bar-fill"]');
    assert.ok(fill.getAttribute('style').includes('repeating-linear-gradient'), 'the bar-fill style holds repeating-linear-gradient');
  } finally { v.dispose(); }
});

test('(2b) a stage that is not running has no data-running and no gradient in its bar-fill', async () => {
  const v = await drawWith(oneStage({ id: '1', running: false, bar: { passed: 1, entered: 4 } }));
  try {
    const row = v.$('[data-role="stage-row"]');
    const bar = row.querySelector('[data-role="bar"]');
    assert.ok(bar.getAttribute('data-running') === null, 'the bar has no data-running attribute');
    const fill = row.querySelector('[data-role="bar-fill"]');
    assert.ok(!(fill.getAttribute('style') ?? '').includes('repeating-linear-gradient'), 'the bar-fill has no repeating-linear-gradient');
  } finally { v.dispose(); }
});

test("(3) a release progress row draws one run-stops-here with the title when the engine's release entry carries runStopsHere", async () => {
  const v = await drawWith({ ...oneStage({ id: '1', mark: true }, { progress: [releaseRow] }), releases: [releaseEntry(true)] });
  try {
    const row = v.$('[data-role="progress-row"][data-row="release"]');
    assert.ok(row, 'the snapshot draws the release progress row');
    const stops = row.querySelectorAll('[data-role="run-stops-here"]');
    assert.equal(stops.length, 1, 'the release row draws exactly one run-stops-here');
    assert.equal(stops[0].getAttribute('title'), RUN_STOP_TITLE, 'run-stops-here carries the run-stop title');
    assert.equal(stops[0].textContent, 'run stops here', 'run-stops-here reads "run stops here"');
  } finally { v.dispose(); }
});

test('(3d) a release progress row draws no run-stops-here when the engine\'s release entry for the marked stage has runStopsHere false', async () => {
  const v = await drawWith({ ...oneStage({ id: '1', mark: true }, { progress: [releaseRow] }), releases: [releaseEntry(false)] });
  try {
    const row = v.$('[data-role="progress-row"][data-row="release"]');
    assert.ok(row, 'the snapshot draws the release progress row');
    assert.ok(row.querySelector('[data-role="run-stops-here"]') === null, 'the release row draws run-stops-here though the release entry has runStopsHere false');
  } finally { v.dispose(); }
});

test('(3b) a release progress row with no marked stage draws no run-stops-here', async () => {
  const v = await drawWith(oneStage({ id: '1', mark: false }, { progress: [releaseRow] }));
  try {
    const row = v.$('[data-role="progress-row"][data-row="release"]');
    assert.ok(row, 'the snapshot draws the release progress row');
    assert.ok(row.querySelector('[data-role="run-stops-here"]') === null, 'the release row draws no run-stops-here');
  } finally { v.dispose(); }
});

test('(3c) a deliverable progress row draws no run-stops-here even when a stage is marked', async () => {
  const v = await drawWith(oneStage({ id: '1', mark: true }, { progress: [deliverableRow] }));
  try {
    const row = v.$('[data-role="progress-row"][data-row="deliverable"]');
    assert.ok(row, 'the snapshot draws the deliverable progress row');
    assert.ok(row.querySelector('[data-role="run-stops-here"]') === null, 'the deliverable row draws no run-stops-here');
  } finally { v.dispose(); }
});
