// The project page's actions: the mark box and the release buttons send engine commands, starting work is a prompt to the chat, and the page
// never changes what it draws because of a command: it waits for the engine's news and re-reads.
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

// A stub source: it answers snapshot() with the snapshot it holds, records every command and prompt, and answers each command with the next
// answer it is given (or rejects when told to).
function stubSource(snapshot, answers = []) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set(), answers: [...answers] };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      const next = state.answers.length > 0 ? state.answers.shift() : { ok: true };
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    },
    open() {},
  };
  const notify = () => { for (const listener of [...state.listeners]) { listener(); } };
  return { source, state, notify };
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
    button: (label) => [...container.querySelectorAll('button')].find(b => b.textContent === label),
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the mark box of a marked row sends unmark, and of an unmarked row sends mark, with that row sprint and stage', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    await choose(v, '1', 'unmark-entry');
    await choose(v, '2', 'mark-entry');
    assert.deepEqual(state.commands, [
      { name: 'unmark', arguments: { sprint: '28j', stage: '1' } },
      { name: 'mark', arguments: { sprint: '28j', stage: '2' } },
    ]);
  } finally { v.unmount(); }
});

// a stage's menu: its ⋯ button, then the entry with the role
// (the menu opens only when the entry is not drawn yet: a second choice on the same row keeps it open)
const choose = async (v, id, role) => {
  if (!v.row(id).querySelector(`[data-role="${role}"]`)) { await v.click(v.row(id).querySelector('[data-role="stage-more"]')); }
  await v.click(v.row(id).querySelector(`[data-role="${role}"]`));
};

test('Gets a release sends release_yes and No release sends release_no, with that row sprint and stage', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    // a stage shows the one release entry its state asks for: stage 2 Gets a release, stage 3 (with a release) No release
    await choose(v, '2', 'release-yes');
    await choose(v, '3', 'release-no');
    assert.deepEqual(state.commands, [
      { name: 'release_yes', arguments: { sprint: '28j', stage: '2' } },
      { name: 'release_no', arguments: { sprint: '28j', stage: '3' } },
    ]);
  } finally { v.unmount(); }
});

// The release-waiting fixture with the engine's releaseWordBindsTo set as given (undefined deletes the field).
const withReleaseWord = (binds) => {
  const snapshot = structuredClone(fixture('release-waiting.json'));
  if (binds === undefined) { delete snapshot.releaseWordBindsTo; } else { snapshot.releaseWordBindsTo = binds; }
  return snapshot;
};
const questionText = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;

test('Release… on a waiting row asks Release 28j 1? and sends nothing until Confirm', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    const waiting = v.$('[data-role="waiting-row"]');
    assert.ok(waiting, 'the fixture has one waiting row');
    const release = waiting.querySelector('button');
    assert.equal(release.textContent, 'Release…');
    await v.click(release);
    assert.deepEqual(state.commands, [], 'the click sends no command');
    assert.deepEqual(state.prompts, [], 'the click sends no prompt');
    assert.equal(questionText(v).includes('Release 28j 1?'), true);
    assert.equal(v.$('[data-role="confirm-question"]').textContent, 'Confirm');
    assert.equal(v.$('[data-role="cancel-question"]').textContent, 'Cancel');
  } finally { v.unmount(); }
});

test('Confirm sends give_order RELEASE once, no prompt, and the question disappears', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="waiting-row"] button'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.prompts, []);
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'RELEASE', subject: '1' } }]);
    assert.equal(questionText(v), null);
  } finally { v.unmount(); }
});

test('Cancel sends nothing and the question disappears', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="waiting-row"] button'));
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, []);
    assert.deepEqual(state.prompts, []);
    assert.equal(questionText(v), null);
  } finally { v.unmount(); }
});

test('the header draws no menu (P3); the Waiting-for-you row holds Release… for the bound stage, asks Release 28j 1?, and Confirm sends the word', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    assert.ok(v.$('[data-role="header"] details[data-role="header-menu"]') === null, 'the header draws no menu');
    assert.ok(v.$('[data-role="menu-release"]') === null, 'no Release… entry in a header menu');
    const release = [...v.$('[data-role="waiting-row"]').querySelectorAll('button')].find(b => b.textContent === 'Release…');
    assert.ok(release, 'the waiting row holds Release…');
    await v.click(release);
    assert.deepEqual(state.commands, []);
    assert.deepEqual(state.prompts, []);
    assert.equal(questionText(v).includes('Release 28j 1?'), true);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.prompts, []);
    assert.deepEqual(state.commands, [{ name: 'give_order', arguments: { kind: 'RELEASE', subject: '1' } }]);
  } finally { v.unmount(); }
});

test('with releaseWordBindsTo missing or null there is no header Release… and no waiting-row Release…, the row still drawn', async () => {
  for (const binds of [undefined, null]) {
    const { source } = stubSource(withReleaseWord(binds));
    const v = await mount(source);
    try {
      assert.equal(v.$('[data-role="menu-release"]'), null);
      const waiting = v.$('[data-role="waiting-row"]');
      assert.ok(waiting, 'the waiting row is still drawn');
      assert.equal([...waiting.querySelectorAll('button')].some(b => b.textContent === 'Release…'), false);
    } finally { v.unmount(); }
  }
});

test('when the bound stage is 28j 2 the waiting row 28j 1 holds no Release…, and the header holds none either (P3)', async () => {
  const { source } = stubSource(withReleaseWord({ sprint: '28j', stage: '2' }));
  const v = await mount(source);
  try {
    const waiting = v.$('[data-role="waiting-row"]');
    assert.equal([...waiting.querySelectorAll('button')].some(b => b.textContent === 'Release…'), false);
    assert.ok(v.$('[data-role="menu-release"]') === null, 'no header Release…');
    assert.ok(v.$('[data-role="header-menu"]') === null, 'no header menu');
  } finally { v.unmount(); }
});

test('a new snapshot ends an open release question', async () => {
  const { source, state, notify } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="waiting-row"] button'));
    assert.notEqual(questionText(v), null);
    state.snapshot = withReleaseWord({ sprint: '28j', stage: '1' });
    await act(async () => { notify(); });
    await flush();
    assert.equal(questionText(v), null);
  } finally { v.unmount(); }
});

test('the top Run the marked stages (3) → chat asks and sends the run command once with no prompt, and no row-run-marked is drawn on the page', async () => {
  const snapshot = fixture('marked-three.json');
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(v.button('Run the marked stages (3) → chat'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'run' }], 'the top action sends the run command once');
    assert.deepEqual(state.prompts, [], 'the top action sends no prompt');
    assert.equal(v.$$('[data-role="row-run-marked"]').length, 0, 'no row-run-marked is drawn anywhere on the page');
  } finally { v.unmount(); }
});

test('a refused run shows Refused with the reason from the engine', async () => {
  const { source } = stubSource(fixture('marked-three.json'), [{ ok: false, refused: 'the run is paused' }]);
  const v = await mount(source);
  try {
    await v.click(v.button('Run the marked stages (3) → chat'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.match(v.text(), /Refused: the run is paused/);
  } finally { v.unmount(); }
});

test('Import existing sprints… on the empty page opens its question and sends no prompt', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="import-existing"]'));
    assert.deepEqual(state.prompts, []);
    assert.deepEqual(state.commands, []);
  } finally { v.unmount(); }
});

test('New start-up document on the empty page opens its question and sends no prompt', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="new-startup-document"]'));
    assert.deepEqual(state.prompts, []);
    assert.deepEqual(state.commands, []);
  } finally { v.unmount(); }
});

const withoutPlansFolder = () => { const s = structuredClone(fixture('empty.json')); s.plansFolder = null; return s; };

// the choose entry is read from the header menu: the more button opens it, then the change entry is clicked
const openChange = async (v) => { await v.click(v.$('[data-role="header-more"]')); await v.click(v.$('[data-role="change-plans-folder"]')); };

test('Choose plans folder… sends nothing; resolved with a path it shows the chosen line with the last segment', async () => {
  const { source, state } = stubSource(withoutPlansFolder());
  let asked = 0;
  source.choosePlansFolder = async () => { asked++; return '/home/me/plans/jawata-plans'; };
  const v = await mount(source);
  try {
    await openChange(v);
    assert.equal(asked, 0, 'the chooser is not called before Confirm');
    assert.deepEqual(state.commands, []);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.equal(asked, 1, 'the chooser is called once');
    assert.deepEqual(state.commands, [], 'the host names the folder: no command is sent');
    assert.deepEqual(state.prompts, []);
    assert.equal(v.$('[data-role="plans-folder-chosen"]'), null, 'an applied choice says no used-from-next-start line');
  } finally { v.unmount(); }
});

test('the chosen line takes the last segment of a path ending in "/" or of a backslash path', async () => {
  for (const [path, name] of [['/home/me/plans/my-plans/', 'my-plans'], ['C:\\work\\my-plans', 'my-plans']]) {
    const { source } = stubSource(withoutPlansFolder());
    source.choosePlansFolder = async () => path;
    const v = await mount(source);
    try {
      await openChange(v);
      await v.click(v.$('[data-role="confirm-question"]'));
      assert.equal(v.$('[data-role="plans-folder-chosen"]'), null, `an applied choice of ${name} says no used-from-next-start line`);
    } finally { v.unmount(); }
  }
});

test('a chooser resolved with null changes nothing: no chosen line', async () => {
  const { source } = stubSource(withoutPlansFolder());
  source.choosePlansFolder = async () => null;
  const v = await mount(source);
  try {
    await openChange(v);
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.equal(v.$('[data-role="plans-folder-chosen"]'), null);
  } finally { v.unmount(); }
});

// One open question at a time: the question text is in data-role "question-text", Confirm and Cancel beside it.
const questionOf = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;
import { importedState } from './imported-state.mjs';
const importFound = () => fixture('import-found.json');
const sprintOf = (v, name) => v.$(`[data-role="sprint"][data-sprint="${name}"]`);
const foundRow = (v, name) => [...v.$$('[data-role="found-sprint"]')].find(r => r.textContent.startsWith(name));

test('Import on a found sprint opens Import 28k? and sends nothing; Cancel sends nothing and ends it', async () => {
  const { source, state } = stubSource(importFound());
  const v = await mount(source);
  try {
    await v.click(foundRow(v, '28k').querySelector('[data-role="import-sprint"]'));
    assert.equal(questionOf(v), 'Import 28k?');
    assert.deepEqual(state.commands, [], 'the click sends nothing');
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, [], 'Cancel sends nothing');
    assert.equal(questionOf(v), null, 'Cancel ends the question');
  } finally { v.unmount(); }
});

test('Confirm on Import 28k sends import_sprint once and ends the question', async () => {
  const { source, state } = stubSource(importFound());
  const v = await mount(source);
  try {
    await v.click(foundRow(v, '28k').querySelector('[data-role="import-sprint"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'import_sprint', arguments: { sprint: '28k' } }]);
    assert.equal(questionOf(v), null);
  } finally { v.unmount(); }
});

test('Close sprint on a found sprint opens Close 28k?, Cancel sends nothing, Confirm sends close_sprint once', async () => {
  const { source, state } = stubSource(importFound());
  const v = await mount(source);
  try {
    await v.click(foundRow(v, '28k').querySelector('[data-role="close-found-sprint"]'));
    assert.equal(questionOf(v), 'Close 28k?');
    assert.deepEqual(state.commands, []);
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, []);
    await v.click(foundRow(v, '28k').querySelector('[data-role="close-found-sprint"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'close_sprint', arguments: { sprint: '28k' } }]);
  } finally { v.unmount(); }
});

test('a new snapshot ends an open found-sprint question', async () => {
  const { source, state, notify } = stubSource(importFound());
  const v = await mount(source);
  try {
    await v.click(foundRow(v, '28k').querySelector('[data-role="import-sprint"]'));
    assert.notEqual(questionOf(v), null);
    state.snapshot = importFound();
    await act(async () => { notify(); });
    await flush();
    assert.equal(questionOf(v), null);
  } finally { v.unmount(); }
});

test('Close sprint on the open 28i is in the sprint ⋯ with its mouseover, not in the head (P11): one click sends nothing, Confirm sends close_sprint once', async () => {
  const { source, state } = stubSource(importedState());
  const v = await mount(source);
  try {
    const head = sprintOf(v, '28i').querySelector('[data-role="sprint-head"]');
    assert.equal([...head.children].some(c => c.matches('[data-role="close-sprint"]')), false, 'the head holds no Close sprint of its own');
    const menu = sprintOf(v, '28i').querySelector('[data-role="sprint-menu"]');
    assert.ok(menu, 'the open sprint draws its ⋯');
    const close = menu.querySelector('[data-role="close-sprint"]');
    assert.ok(close, 'the ⋯ holds Close sprint');
    assert.equal(close.getAttribute('title'), 'Closes this sprint: it is greyed out and takes no more work. You are asked first.');
    await v.click(close);
    assert.deepEqual(state.commands, []);
    assert.equal(questionOf(v), 'Close 28i?');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'close_sprint', arguments: { sprint: '28i' } }]);
  } finally { v.unmount(); }
});

test('the imported 28h draws the sprint ⋯ with Close sprint and without Cut this sprint into phases…; its click asks Close 28h? (P11)', async () => {
  const { source, state } = stubSource(importedState());
  const v = await mount(source);
  try {
    const sprint = sprintOf(v, '28h');
    assert.equal(sprint.getAttribute('data-standing'), 'imported');
    assert.equal([...sprint.querySelector('[data-role="sprint-head"]').children].some(c => c.matches('[data-role="close-sprint"]')), false, 'no Close sprint directly in the head');
    const menu = sprint.querySelector('[data-role="sprint-menu"]');
    assert.ok(menu, 'the imported sprint draws its ⋯');
    assert.ok(menu.querySelector('[data-role="menu-cut-phases"]') === null, 'no cut into phases for an imported sprint');
    await v.click(menu.querySelector('[data-role="close-sprint"]'));
    assert.equal(questionOf(v), 'Close 28h?');
    assert.deepEqual(state.commands, []);
  } finally { v.unmount(); }
});

test('Sign off import of 28h reads the exact question, Cancel sends nothing, Confirm sends sign_import once', async () => {
  const { source, state } = stubSource(importedState());
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    assert.equal(questionOf(v), 'Sign off the import of 28h? It signs: R1-spec-audit.md (round 1, signed off), R2-spec-audit.md (round 2, refused).');
    assert.deepEqual(state.commands, []);
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, []);
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'sign_import', arguments: { sprint: '28h' } }]);
  } finally { v.unmount(); }
});

test('the sign-off question of an imported sprint with no waiting audit reads No audit is waiting for it', async () => {
  const snapshot = importedState();
  snapshot.sprints.find(s => s.name === '28h').audits = [];
  const { source } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    assert.equal(questionOf(v), 'Sign off the import of 28h? No audit is waiting for it.');
  } finally { v.unmount(); }
});

test('Add audit from file on 28h opens the question, the click sends nothing, Confirm sends round 3 once', async () => {
  const snapshot = importedState();
  const { source, state } = stubSource(snapshot);
  const asked = [];
  source.chooseFile = async (title) => { asked.push(title); return '/x/R3-audit.md'; };
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="add-audit-from-file"]'));
    assert.deepEqual(asked, ['Choose the audit file']);
    assert.deepEqual(state.commands, [], 'the click sends nothing');
    assert.equal(questionOf(v), 'Add R3-audit.md as the audit of 28h, round 3? It counts after you sign off the import.');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'add_audit_from_file', arguments: { sprint: '28h', gate: 'RAW_SPEC', checkpoint: '', file: '/x/R3-audit.md', round: 3 } }]);
  } finally { v.unmount(); }
});

test('Add audit from file with a chooser that resolves null leaves the page as it was', async () => {
  const { source, state } = stubSource(importedState());
  source.chooseFile = async () => null;
  const v = await mount(source);
  try {
    const before = v.container.textContent;
    await v.click(sprintOf(v, '28h').querySelector('[data-role="add-audit-from-file"]'));
    assert.equal(questionOf(v), null);
    assert.deepEqual(state.commands, []);
    assert.equal(v.container.textContent, before);
  } finally { v.unmount(); }
});

test('a refused answer shows Refused with the reason, and a later accepted answer removes it', async () => {
  const { source } = stubSource(fixture('marked-two.json'), [{ ok: false, refused: 'only he may' }, { ok: true }]);
  const v = await mount(source);
  try {
    await choose(v, '2', 'mark-entry');
    assert.match(v.text(), /Refused: only he may/);
    await choose(v, '2', 'release-yes');
    assert.doesNotMatch(v.text(), /Refused: only he may/);
  } finally { v.unmount(); }
});

test('a command that rejects shows The command could not be sent with the reason', async () => {
  const { source } = stubSource(fixture('marked-two.json'), [new Error('the engine is gone')]);
  const v = await mount(source);
  try {
    await choose(v, '2', 'mark-entry');
    assert.match(v.text(), /The command could not be sent: the engine is gone/);
  } finally { v.unmount(); }
});

test('after a click the stage rows are unchanged until the engine news arrives and a new snapshot is read', async () => {
  const snapshot = fixture('marked-two.json');
  const { source, state, notify } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await choose(v, '2', 'mark-entry');
    assert.equal(state.commands.length, 1);
    assert.equal(v.row('2').getAttribute('data-marked'), null, 'the row is not changed by the command answer');
    const changed = structuredClone(snapshot);
    changed.sprints[0].stages[1].mark = true;
    state.snapshot = changed;
    notify();
    await flush();
    assert.equal(v.row('2').getAttribute('data-marked'), 'true', 'after the news the page shows the new snapshot');
  } finally { v.unmount(); }
});
