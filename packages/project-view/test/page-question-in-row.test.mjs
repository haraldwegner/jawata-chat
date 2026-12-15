// A question the page asks (Confirm, Cancel) opens in the row that was clicked (28i R1.1 page repair P3, ledger row 28i-UX-3).
// Until 0.2.30 every question opened in one line under the header: on a long page the row he clicked is far below it, so the question
// appeared out of sight and the click seemed to do nothing. One click still sends nothing (R1.1 D15: his decisions ask twice).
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
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

/**
 * A project in which every question of the page can be asked: the open sprint 28j with its steps unlocked and two documents, its
 * stage 1 marked, with a checkpoint, an audit that can be overridden and a plan; the imported sprint 28h; the found sprint 28k; and a
 * waiting row of each kind. The release word binds to 28j 1 (the fixture's).
 */
function everythingAsks() {
  const snap = structuredClone(fixture('release-waiting.json'));
  const open = snap.sprints[0];
  for (const p of open.phases) { p.lock = null; }
  open.phases.find(p => p.phase === 'SPEC').document = 'docs/SPEC.md';
  open.phases.find(p => p.phase === 'PLAN').document = 'docs/PLAN.md';
  const stage = open.stages[0];
  stage.mark = true;
  stage.checkpoint = 'C1';
  stage.audit = { against: '', file: null, hireId: null, overridable: true, round: null, state: 'missing', text: 'not audited' };
  const imported = structuredClone(open);
  imported.name = '28h';
  imported.standing = 'imported';
  for (const s of imported.stages) { s.mark = false; }
  snap.sprints.push(imported);
  snap.notInTheRecordYet = {
    count: 1,
    plans: [],
    sprints: [{ name: '28k', documents: { raw: '', brainstorm: '', spec: '/p/28k/spec.md', plan: '', design: '' }, stageCount: 3, progress: { passed: 1, entered: 4 }, unread: [] }],
  };
  snap.waitingForYou = [
    { kind: 'signOff', sprint: '28j', phase: 'SPEC' },
    { kind: 'approvePlan', sprint: '28j', phase: 'PLAN' },
    { kind: 'release', sprint: '28j', stage: '1', state: 'ready' },
  ];
  return snap;
}

async function shown(snapshot) {
  const sent = { commands: [], prompts: [] };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, {
      snapshot,
      onCommand: (command) => { sent.commands.push(command); },
      onPrompt: (text) => { sent.prompts.push(text); },
      onOpen: () => {},
      onChooseFile: () => Promise.resolve('/p/audits/audit.md'),
    }));
  });
  const sprint = (name) => container.querySelector(`[data-role="sprint"][data-sprint="${name}"]`);
  return {
    sent,
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    sprint,
    phase: (name, step) => sprint(name).querySelector(`[data-role="phase"][data-phase="${step}"]`),
    stage: (name, id) => sprint(name).querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    waiting: (words) => [...container.querySelectorAll('[data-role="waiting-row"]')].find(row => row.textContent.includes(words)),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); await flush(); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** The rows of the page: what "the row that was clicked" is for a button, and for the question it opens. */
const ROWS = [
  '[data-role="header"]', '[data-role="top-run"]', '[data-role="sprint-head"]', '[data-role="phase"]', '[data-role="stage-row"]',
  '[data-role="plan-row"]', '[data-role="waiting-row"]', '[data-role="found-sprint"]',
].join(', ');

/** Every open question of the page: a command's, the release word's, and the Remove stage's confirm. */
const QUESTIONS = '[data-role="question"], [data-role="release-question"], [data-role="confirm-remove-stage"]';

/** Each question the page asks: its name, the button that opens it, and the words it asks with. */
const ASKED = [
  ['Sign off on a document step', v => v.phase('28j', 'SPEC').querySelector('[data-role="sign-off"]'), 'Sign off SPEC of 28j?'],
  ['Approve plan', v => v.sprint('28j').querySelector('[data-role="approve-plan"]'), 'Approve the plan of 28j?'],
  ['Close sprint', v => v.sprint('28j').querySelector('[data-role="close-sprint"]'), 'Close 28j?'],
  ['Sign off import', v => v.sprint('28h').querySelector('[data-role="sign-import-sprint"]'), 'Sign off the import of 28h?'],
  ['Close plan', v => v.stage('28j', '1').querySelector('[data-role="close-plan"]'), 'Close plan the release of the page?'],
  ['Run the marked stages, the top button', v => v.$('[data-role="run-marked"]'), 'Run the marked stages (1)?'],
  ['Run the marked stages, in a row\'s menu', v => v.stage('28j', '1').querySelector('[data-role="row-run-marked"]'), 'Run the marked stages (1)?'],
  ['Override… of the spec audit', v => v.phase('28j', 'SPEC').querySelector('[data-role="override"]'), 'Override the spec audit of 28j?'],
  ['Override… of the plan audit', v => v.phase('28j', 'PLAN').querySelector('[data-role="override"]'), 'Override the plan audit of 28j?'],
  ['Override… of a checkpoint audit', v => v.stage('28j', '1').querySelector('[data-role="override"]'), 'Override the checkpoint audit of 1 of 28j?'],
  ['Add audit from file… on the SPEC step', v => v.phase('28j', 'SPEC').querySelector('[data-role="add-audit-from-file"]'), 'Add audit.md as the audit of 28j, round 1?'],
  ['Add audit from file… on a stage\'s checkpoint', v => v.stage('28j', '1').querySelector('[data-role="add-audit-from-file"]'), 'Add audit.md as the audit of 28j, round 1?'],
  ['Import of a found sprint', v => v.$('[data-role="import-sprint"]'), 'Import 28k?'],
  ['Close sprint of a found sprint', v => v.$('[data-role="close-found-sprint"]'), 'Close 28k?'],
  ['Sign off in a waiting row', v => v.$('[data-role="waiting-sign-off"]'), 'Sign off SPEC of 28j?'],
  ['Approve plan in a waiting row', v => v.$('[data-role="waiting-approve-plan"]'), 'Approve the plan of 28j?'],
  ['Release… in a waiting row', v => v.waiting('ready to release').querySelector('button'), 'Release 28j 1?'],
  ['Release… in the header\'s menu', v => v.$('[data-role="menu-release"]'), 'Release 28j 1?'],
  ['Remove stage', v => v.stage('28j', '1').querySelector('[data-role="remove-stage"]'), 'Confirm remove stage'],
];

for (const [name, opener, words] of ASKED) {
  test(`${name}: the question opens in the row that was clicked, and the click sends nothing`, async () => {
    const v = await shown(everythingAsks());
    try {
      const button = opener(v);
      assert.ok(button, `${name}: the page draws its button`);
      const row = button.closest(ROWS);
      assert.ok(row, `${name}: its button is in a row`);
      await v.click(button);

      const open = v.$$(QUESTIONS);
      assert.equal(open.length, 1, `${name}: one question is open, found ${open.length}`);
      assert.ok(open[0].textContent.includes(words), `${name}: it asks "${words}", found "${open[0].textContent}"`);
      const rowOfQuestion = open[0].closest(ROWS);
      assert.ok(rowOfQuestion === row, `${name}: the question is in the row that was clicked (${row.dataset.role}), found it in ${rowOfQuestion ? rowOfQuestion.dataset.role : 'no row'}`);
      assert.deepEqual(v.sent.commands, [], `${name}: one click sends no command`);
      assert.deepEqual(v.sent.prompts, [], `${name}: one click types nothing into the chat`);
    } finally { v.dispose(); }
  });
}

test('one question is open at a time: asking in another row moves it there', async () => {
  const v = await shown(everythingAsks());
  try {
    await v.click(v.sprint('28j').querySelector('[data-role="close-sprint"]'));
    await v.click(v.phase('28j', 'SPEC').querySelector('[data-role="sign-off"]'));
    const open = v.$$('[data-role="question"]');
    assert.equal(open.length, 1, 'one question');
    assert.ok(open[0].closest(ROWS) === v.phase('28j', 'SPEC'), 'it is in the row clicked last');
    assert.deepEqual(v.sent.commands, [], 'nothing was sent');
  } finally { v.dispose(); }
});

test('Confirm in the row sends the row\'s command once and ends the question; Cancel sends nothing and ends it', async () => {
  const v = await shown(everythingAsks());
  try {
    await v.click(v.stage('28j', '1').querySelector('[data-role="close-plan"]'));
    await v.click(v.stage('28j', '1').querySelector('[data-role="cancel-question"]'));
    assert.deepEqual(v.sent.commands, [], 'Cancel sends nothing');
    assert.equal(v.$('[data-role="question"]'), null, 'Cancel ends the question');

    await v.click(v.stage('28j', '1').querySelector('[data-role="close-plan"]'));
    await v.click(v.stage('28j', '1').querySelector('[data-role="confirm-question"]'));
    assert.deepEqual(v.sent.commands, [{ name: 'close_plan', arguments: { plan: 'plan-fixture-01' } }]);
    assert.equal(v.$('[data-role="question"]'), null, 'Confirm ends the question');
  } finally { v.dispose(); }
});
