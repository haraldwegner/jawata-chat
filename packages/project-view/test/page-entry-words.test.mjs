// The mouseover of a work entry is a plain sentence of the page: what happens and that you are asked first.
// It is never the prompt text the engine gives the agent (the snapshot's orderWords). Nothing is typed on the page for the row words.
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

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

/** Renders the page with the snapshot given; returns the query helpers and dispose. */
async function shown(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onPrompt() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const PHASES_28J = (snapshot) => snapshot.orderWords.PHASES.find(r => r.sprint === '28j').words;

/** A clone of marked-two.json in which stage 3 of 28j waits for its release, and the release word binds to it. */
function withReleaseWaiting() {
  const snapshot = structuredClone(fixture('marked-two.json'));
  snapshot.waitingForYou = [{ sprint: '28j', stage: '3', state: 'ready' }];
  snapshot.releaseWordBindsTo = { sprint: '28j', stage: '3' };
  return snapshot;
}

// The four mouseover sentences of the work entries, as the page holds them.
const ENTRY_RELEASE = 'Your release word for R3. It asks once more before it does anything; then the word is recorded with the time and the exact commits, and jawata releases.';
const STAGE3_RELEASE_ENTRY = '[data-role="sprint"][data-sprint="28j"] [data-role="stage-row"][data-stage-id="3"] [data-role="release-entry"]';
/** Opens the ⋯ menu of stage 3 of 28j (the release entry lives in the stage row's menu). */
async function openStage3Menu(v) {
  await act(async () => { v.$('[data-role="sprint"][data-sprint="28j"] [data-role="stage-row"][data-stage-id="3"] [data-role="stage-more"]').click(); });
}
const ENTRY_IMPORT = 'Asks main to find the sprints already in your plans folder and enter them into the project record; you are asked first.';
const ENTRY_STARTUP = 'Asks main to write a start-up document with you and cut it into sprints; you are asked first.';
const ENTRY_PHASES = 'Asks main to cut this sprint into phases with you, entering only the phases you agree to and placing the stages in them; you are asked first.';

/** The engine's own words for the four kinds in this snapshot: a mouseover must never equal them. */
function engineWords(snapshot) {
  const words = [snapshot.orderWords?.IMPORT, snapshot.orderWords?.STARTUP_DOCUMENT, snapshot.orderWords?.RELEASE];
  for (const row of snapshot.orderWords?.PHASES ?? []) { if (row.sprint === '28j') { words.push(row.words); } }
  return words.filter(w => typeof w === 'string');
}

/** One mouseover is one plain sentence of the page: exactly the sentence, one full stop at its end, the words you are asked first, and no engine text. */
function assertPlainSentence(title, sentence, snapshot) {
  assert.equal(title, sentence);
  assert.equal(title.includes('\n'), false, 'no line break');
  assert.equal(title.split('.').length - 1, 1, 'exactly one full stop');
  assert.equal(title.endsWith('.'), true, 'the full stop is the last character');
  assert.equal(title.includes('you are asked first'), true, 'it says you are asked first');
  for (const words of engineWords(snapshot)) { assert.notEqual(title, words, 'not the engine words for the kind'); }
  for (const text of ['project tool', 'action ', 'sprint_found', 'sprint_add', 'phase_add', 'stage_place']) {
    assert.equal(title.includes(text), false, `no engine text: ${text}`);
  }
}

test("every work entry's mouseover is one plain sentence that says what happens and that you are asked first, and is not the engine's prompt text", async () => {
  const empty = fixture('empty.json');
  const emptyView = await shown(empty);
  try {
    assertPlainSentence(emptyView.$('[data-role="import-existing"]').getAttribute('title'), ENTRY_IMPORT, empty);
    assertPlainSentence(emptyView.$('[data-role="new-startup-document"]').getAttribute('title'), ENTRY_STARTUP, empty);
  } finally { emptyView.dispose(); }

  const waiting = withReleaseWaiting();
  const waitingView = await shown(waiting);
  try {
    await openStage3Menu(waitingView);
    const entry = waitingView.$(STAGE3_RELEASE_ENTRY);
    assert.ok(entry !== null, 'the release entry is in the menu of stage 3');
    assert.equal(entry.getAttribute('title'), ENTRY_RELEASE, 'the release entry carries the release title (two sentences by the census, frame 5, so not the one-sentence rule)');
  } finally { waitingView.dispose(); }

});

test('the import-existing button of an empty page carries the page\'s import sentence, not the IMPORT words of orderWords', async () => {
  const snapshot = fixture('empty.json');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="import-existing"]').getAttribute('title'), ENTRY_IMPORT);
    assert.notEqual(v.$('[data-role="import-existing"]').getAttribute('title'), snapshot.orderWords.IMPORT);
  } finally { v.dispose(); }
});

test('the new-startup-document button of an empty page carries the page\'s start-up sentence, not the STARTUP_DOCUMENT words of orderWords', async () => {
  const snapshot = fixture('empty.json');
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="new-startup-document"]').getAttribute('title'), ENTRY_STARTUP);
    assert.notEqual(v.$('[data-role="new-startup-document"]').getAttribute('title'), snapshot.orderWords.STARTUP_DOCUMENT);
  } finally { v.dispose(); }
});

test('the page draws no menu import-existing entry and no menu release entry, whatever orderWords holds (P3)', async () => {
  const snapshot = fixture('marked-two.json');
  const v = await shown(snapshot);
  try {
    assert.ok(v.$('[data-role="menu-import-existing"]') === null, 'no menu-import-existing');
    assert.ok(v.$('[data-role="menu-release"]') === null, 'no menu-release');
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header-menu');
  } finally { v.dispose(); }
});

test('the Release… button of the waiting row of 28j stage 3 carries the page\'s release sentence, not the RELEASE words of orderWords', async () => {
  const snapshot = withReleaseWaiting();
  const v = await shown(snapshot);
  try {
    await openStage3Menu(v);
    const entry = v.$(STAGE3_RELEASE_ENTRY);
    assert.ok(entry !== null, 'the release entry is in the menu of stage 3');
    assert.equal(entry.getAttribute('title'), ENTRY_RELEASE);
    assert.notEqual(entry.getAttribute('title'), snapshot.orderWords.RELEASE);
  } finally { v.dispose(); }
});

test('the import-existing button carries the page\'s sentence, not the words of an order row, also when orderWords holds no IMPORT words', async () => {
  const snapshot = structuredClone(fixture('empty.json'));
  delete snapshot.orderWords.IMPORT;
  snapshot.orders = [{ kind: 'IMPORT', state: 'WAITING', words: 'typed in the order row', waits: '', withdrawable: true, id: 'ord-1' }];
  const v = await shown(snapshot);
  try {
    assert.equal(v.$('[data-role="import-existing"]').getAttribute('title'), ENTRY_IMPORT);
    assert.notEqual(v.$('[data-role="import-existing"]').getAttribute('title'), 'typed in the order row');
  } finally { v.dispose(); }
});

test('with no orderWords key the page still accepts the snapshot and the four entries still carry their sentences', async () => {
  const snapshot = withReleaseWaiting();
  delete snapshot.orderWords;
  assert.equal(isProjectSnapshot(snapshot), true, 'the guard accepts a snapshot with no orderWords');
  const v = await shown(snapshot);
  try {
    assert.ok(v.$('[data-role="menu-import-existing"]') === null, 'no menu-import-existing');
    assert.ok(v.$('[data-role="menu-release"]') === null, 'no menu-release');
    await openStage3Menu(v);
    const entry = v.$(STAGE3_RELEASE_ENTRY);
    assert.ok(entry !== null, 'the release entry is in the menu of stage 3');
    assert.equal(entry.getAttribute('title'), ENTRY_RELEASE);
  } finally { v.dispose(); }
});

test('the page of a project with sprints and a named plans folder draws no refresh arrow and no element with the REFRESH words of orderWords as its mouseover', async () => {
  const snapshot = fixture('marked-two.json');
  assert.equal(typeof snapshot.orderWords.REFRESH, 'string');
  assert.ok(snapshot.plansFolder, 'the plans folder is named');
  const v = await shown(snapshot);
  try {
    assert.ok(v.$('[data-role="refresh"]') === null, 'no refresh arrow is drawn');
    const withWords = v.$$('[title]').filter(el => el.getAttribute('title') === snapshot.orderWords.REFRESH);
    assert.equal(withWords.length, 0, 'no element has the REFRESH words as its mouseover');
  } finally { v.dispose(); }
});

test('with no REFRESH key in orderWords the page still renders and draws no refresh arrow', async () => {
  const snapshot = fixture('marked-two.json');
  delete snapshot.orderWords.REFRESH;
  const v = await shown(snapshot);
  try {
    assert.ok(v.$('[data-role="sprint"]') !== null, 'the page renders its sprints');
    assert.ok(v.$('[data-role="refresh"]') === null, 'no refresh arrow is drawn');
  } finally { v.dispose(); }
});

test('the guard refuses orderWords whose IMPORT is a number, whose PHASES row has no words, or whose orderWords is text, and accepts the fixtures', () => {
  const badImport = structuredClone(fixture('marked-two.json'));
  badImport.orderWords.IMPORT = 3;
  assert.equal(isProjectSnapshot(badImport), false, 'IMPORT as a number is refused');

  const badRow = structuredClone(fixture('marked-two.json'));
  badRow.orderWords.PHASES = [{ sprint: '28j' }];
  assert.equal(isProjectSnapshot(badRow), false, 'a PHASES row with no words is refused');

  const badWhole = structuredClone(fixture('marked-two.json'));
  badWhole.orderWords = 'x';
  assert.equal(isProjectSnapshot(badWhole), false, 'orderWords as text is refused');

  for (const name of ['empty.json', 'marked-two.json', 'stages-28h-bugfixes.json']) {
    assert.equal(isProjectSnapshot(fixture(name)), true, `${name} is accepted`);
  }
});

// FX-C5 (P7, P9, P12, P15, P21, P24): every control that decides something has a mouseover that says what it does.
import { importedState } from './imported-state.mjs';

const MARKS = 'Marked stages are worked, in order, when you press Run.';
const SIGN_OFF_WORDS = 'Signs this document off as yours. You are asked first.';
const SIGN_OFF_ENTRY_WORDS = 'Records your sign-off of the document as it stands, with the time and its exact version. Asks once more before it does.';
const OPEN_ENTRY_WORDS = 'Opens the sprint document in the editor.';

/** Opens the ⋯ menu of the document row of the step given (T6b: the document rows' entries live in that menu). */
async function openDocumentMenu(v, step) {
  await act(async () => { v.$(`[data-role="phase"][data-phase="${step}"] [data-role="document-more"]`).click(); });
}

/** marked-two.json with its SPEC document row drawn with a document and a waiting sign-off row for it; lock is the engine's lock text or none. */
function withSpecToSign(lock) {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const sprint = snapshot.sprints[0];
  const spec = sprint.documentSteps.find(d => d.documentStep === 'SPEC');
  spec.document = '/a/b/spec.md';
  if (lock === null) { delete spec.lock; } else { spec.lock = lock; }
  snapshot.waitingForYou = [{ kind: 'signOff', sprint: sprint.name, documentStep: 'SPEC' }];
  return snapshot;
}

/** marked-two.json with the sprint cut into two phases of his, so that each phase draws its box. */
function withPhases() {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const sprint = snapshot.sprints[0];
  sprint.phases = [{ name: 'one', plan: 'plans/one.md', approved: true }, { name: 'two', plan: 'plans/two.md', approved: false }];
  for (const stage of sprint.stages) { stage.phase = ['1', '2'].includes(stage.id) ? 'one' : 'two'; }
  return snapshot;
}


test('P9 the document row menu holds Sign off… with its mouseover, when no lock holds it', async () => {
  const v = await shown(withSpecToSign(null));
  try {
    await openDocumentMenu(v, 'SPEC');
    const entry = v.$('[data-role="doc-sign-off-entry"]');
    assert.ok(entry !== null, 'the sign-off entry is drawn in the menu');
    assert.equal(entry.getAttribute('title'), SIGN_OFF_ENTRY_WORDS);
  } finally { v.dispose(); }
});

test('P9 the document row menu Sign off… with a lock is disabled and its mouseover is the lock', async () => {
  const v = await shown(withSpecToSign('the spec cannot be signed yet'));
  try {
    await openDocumentMenu(v, 'SPEC');
    const entry = v.$('[data-role="doc-sign-off-entry"]');
    assert.ok(entry !== null, 'the sign-off entry is drawn in the menu');
    assert.equal(entry.disabled, true);
    assert.equal(entry.getAttribute('title'), 'the spec cannot be signed yet');
  } finally { v.dispose(); }
});

test('the document row menu holds Open the document with its mouseover', async () => {
  const v = await shown(withSpecToSign(null));
  try {
    await openDocumentMenu(v, 'SPEC');
    const entry = v.$('[data-role="doc-open-entry"]');
    assert.ok(entry !== null, 'the open entry is drawn in the menu');
    assert.equal(entry.getAttribute('title'), OPEN_ENTRY_WORDS);
  } finally { v.dispose(); }
});

