// The project page draws the engine's final fields and works nothing out: a sprint with no started stage draws no state phrase
// and no decisions row; "run stops here" is drawn on the one release row that holds the flagged stage; "run ends here" is drawn
// on the one stage row the engine flags runEndsHere; a phase's plan approval row names its phase; the guard refuses a
// non-boolean runEndsHere.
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

const { ProjectView, isProjectSnapshot } = await import('../dist/index.js');
/** Reads a recorded page state from the fixtures folder, as the engine recorded it. */
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

/** Mounts the project view on a snapshot and returns the query helpers and a dispose. */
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

const waitingTexts = (v) => v.$$('[data-role="waiting-row"]').map(row => row.textContent.trim());

test('(a) in the recorded state stages-28h-bugfixes, sprint 28h-bugfixes (stateStep null, statePhrase "", a stage running) draws no sprint phrase, keeps its state words, and offers no Brainstorm decisions row', async () => {
  const snapshot = fixture('stages-28h-bugfixes.json');
  const sprint = snapshot.sprints.find(s => s.name === '28h-bugfixes');
  assert.ok(sprint, 'the recorded state holds no sprint 28h-bugfixes');
  assert.equal(sprint.stateStep, null, 'sprint 28h-bugfixes is not stateStep null in the recorded state');
  assert.equal(sprint.statePhrase, '', 'sprint 28h-bugfixes is not statePhrase "" in the recorded state');
  assert.ok(sprint.stages.some(t => t.running === true || (t.plans ?? []).length > 0), 'sprint 28h-bugfixes has no started stage');
  const v = await drawWith(snapshot);
  try {
    assert.equal(v.$('[data-role="sprint"][data-sprint="28h-bugfixes"] [data-role="sprint-phrase"]'), null, 'sprint 28h-bugfixes draws a sprint phrase');
    const state = v.$('[data-role="sprint"][data-sprint="28h-bugfixes"] [data-role="sprint-state"]');
    assert.ok(state && state.textContent.trim() !== '', 'sprint 28h-bugfixes draws no state words');
    assert.equal(waitingTexts(v).find(t => t.startsWith('28h-bugfixes') && t.endsWith('Brainstorm  decisions')), undefined, 'a waiting row offers decisions for sprint 28h-bugfixes');
  } finally { v.dispose(); }
});

test('(a control) the same state with the engine sending BRAINSTORM and its phrase draws the phrase and the decisions row, so (a) can fail', async () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  const sprint = snapshot.sprints.find(s => s.name === '28h-bugfixes');
  sprint.stateStep = 'BRAINSTORM';
  sprint.statePhrase = 'back at its brainstorm';
  snapshot.waitingForYou.push({ kind: 'decisions', sprint: '28h-bugfixes', documentStep: 'BRAINSTORM', gateWord: 'Brainstorm', needWord: 'decisions' });
  const v = await drawWith(snapshot);
  try {
    const phrase = v.$('[data-role="sprint"][data-sprint="28h-bugfixes"] [data-role="sprint-phrase"]');
    assert.ok(phrase, 'the page draws no sprint phrase for a BRAINSTORM sprint');
    assert.equal(phrase.textContent, 'back at its brainstorm');
    assert.ok(waitingTexts(v).includes('28h-bugfixes · Brainstorm  decisions'), 'the page draws no decisions row for the BRAINSTORM sprint');
  } finally { v.dispose(); }
});

for (const name of ['marked-three.json', 'marked-two.json', 'single-paused.json']) {
  test(`(b) in the recorded state ${name}, "run stops here" is drawn on exactly one release row, the one holding the flagged stage`, async () => {
    const snapshot = fixture(name);
    const flagged = snapshot.releases.filter(r => r.runStopsHere === true);
    assert.equal(flagged.length, 1, 'the recorded state does not flag exactly one releases entry');
    const entry = flagged[0];
    const sprint = snapshot.sprints.find(s => s.name === entry.sprint);
    assert.ok(sprint, `the recorded state holds no sprint ${entry.sprint}`);
    const held = (sprint.progress ?? []).find(r => r.row === 'release' && r.stages.includes(entry.stage));
    assert.ok(held, `no progress release row of ${entry.sprint} holds stage ${entry.stage}`);
    const v = await drawWith(snapshot);
    try {
      const stops = v.$$('[data-role="run-stops-here"]');
      assert.equal(stops.length, 1, `the page draws ${stops.length} run stops here elements, not one`);
      const row = stops[0].closest('[data-role="progress-row"]');
      assert.ok(row, 'run stops here is not inside a progress row');
      assert.equal(row.getAttribute('data-row'), 'release', 'run stops here is not on a release row');
      assert.equal(row.getAttribute('data-name'), held.name, 'run stops here is on another release row');
      if (name === 'marked-three.json') {
        assert.equal(row.querySelector('[data-role="release-state"]')?.textContent, 'after 3', 'the row holding run stops here does not read "after 3"');
      }
    } finally { v.dispose(); }
  });
}

test('(c) with runStopsHere false everywhere and runEndsHere true on one stage row, "run ends here" is drawn on that stage row and nowhere else', async () => {
  const snapshot = fixture('marked-two.json');
  for (const r of snapshot.releases) r.runStopsHere = false;
  for (const w of snapshot.waitingForYou) if (w.kind === 'release') w.runStopsHere = false;
  for (const s of snapshot.sprints) for (const t of s.stages ?? []) t.runEndsHere = false;
  const sprint = snapshot.sprints.find(s => (s.standing ?? 'open') !== 'closed' && (s.stages ?? []).length > 0);
  assert.ok(sprint, 'the recorded state holds no open sprint with stages');
  const target = sprint.stages[0];
  target.runEndsHere = true;
  const v = await drawWith(snapshot);
  try {
    const ends = v.$$('[data-role="run-ends-here"]');
    assert.equal(ends.length, 1, `the page draws ${ends.length} run ends here elements, not one`);
    assert.equal(ends[0].textContent, 'run ends here');
    const stageRow = ends[0].closest('[data-role="stage-row"]');
    assert.ok(stageRow, 'run ends here is not inside a stage row');
    assert.equal(stageRow.getAttribute('data-stage-id'), target.id, 'run ends here is on another stage row');
    assert.equal(stageRow.closest('[data-role="sprint"]')?.getAttribute('data-sprint'), sprint.name, 'the stage row is not in the flagged sprint');
  } finally { v.dispose(); }

  for (const s of snapshot.sprints) for (const t of s.stages ?? []) t.runEndsHere = false;
  const none = await drawWith(snapshot);
  try {
    assert.equal(none.$$('[data-role="run-ends-here"]').length, 0, 'the page draws run ends here with no stage flagged');
  } finally { none.dispose(); }
});

test('(d) in the recorded approval state, sprint 28k has two plan approval rows: "28k · Plan  plan approval" and "28k · Plan of phase 2f  plan approval"', async () => {
  const v = await drawWith(fixture('waiting-approval.json'));
  try {
    const approvals = waitingTexts(v).filter(t => t.startsWith('28k') && t.includes('plan approval')).sort();
    assert.deepEqual(approvals, ['28k · Plan  plan approval', '28k · Plan of phase 2f  plan approval'].sort());
  } finally { v.dispose(); }
});

test('(e) the guard accepts the recorded marked-two state and refuses a state whose first sprint first stage has runEndsHere 7', () => {
  assert.equal(isProjectSnapshot(fixture('marked-two.json')), true, 'the recorded marked-two state is refused by the guard');
  const broken = fixture('marked-two.json');
  broken.sprints[0].stages[0].runEndsHere = 7;
  assert.equal(isProjectSnapshot(broken), false, 'a stage whose runEndsHere is a number is accepted by the guard');
});
