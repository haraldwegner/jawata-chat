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

const { ProjectPage, RELEASE_WORD } = await import('../dist/index.js');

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
    prompt(text) { state.prompts.push(text); },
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
    await v.click(v.row('1').querySelector('[data-role="mark"]'));
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.deepEqual(state.commands, [
      { name: 'unmark', arguments: { sprint: '28j', stage: '1' } },
      { name: 'mark', arguments: { sprint: '28j', stage: '2' } },
    ]);
  } finally { v.unmount(); }
});

test('Gets a release sends release_yes and No release sends release_no, with that row sprint and stage', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="release-yes"]'));
    await v.click(v.row('2').querySelector('[data-role="release-no"]'));
    assert.deepEqual(state.commands, [
      { name: 'release_yes', arguments: { sprint: '28j', stage: '2' } },
      { name: 'release_no', arguments: { sprint: '28j', stage: '2' } },
    ]);
  } finally { v.unmount(); }
});

// The release-waiting fixture with the engine's releaseWordBindsTo set as given (undefined deletes the field).
const withReleaseWord = (binds) => {
  const snapshot = structuredClone(fixture('release-waiting.json'));
  if (binds === undefined) { delete snapshot.releaseWordBindsTo; } else { snapshot.releaseWordBindsTo = binds; }
  return snapshot;
};
const questionText = (v) => v.$('[data-role="release-question"]')?.textContent ?? null;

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
    assert.equal(v.$('[data-role="confirm-release"]').textContent, 'Confirm');
    assert.equal(v.$('[data-role="cancel-release"]').textContent, 'Cancel');
  } finally { v.unmount(); }
});

test('Confirm sends the release word once as a prompt, no command, and the question disappears', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="waiting-row"] button'));
    await v.click(v.$('[data-role="confirm-release"]'));
    assert.deepEqual(state.prompts, ['release']);
    assert.deepEqual(state.commands, []);
    assert.equal(questionText(v), null);
  } finally { v.unmount(); }
});

test('Cancel sends nothing and the question disappears', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="waiting-row"] button'));
    await v.click(v.$('[data-role="cancel-release"]'));
    assert.deepEqual(state.commands, []);
    assert.deepEqual(state.prompts, []);
    assert.equal(questionText(v), null);
  } finally { v.unmount(); }
});

test('the header menu holds Release… for the bound stage, asks the same question, and Confirm sends the word', async () => {
  const { source, state } = stubSource(withReleaseWord({ sprint: '28j', stage: '1' }));
  const v = await mount(source);
  try {
    const menu = v.$('[data-role="header"] details[data-role="header-menu"]');
    assert.ok(menu, 'the header holds the menu');
    assert.equal(menu.querySelector('summary').textContent, '⋯');
    await v.click(menu.querySelector('[data-role="menu-release"]'));
    assert.deepEqual(state.commands, []);
    assert.deepEqual(state.prompts, []);
    assert.equal(questionText(v).includes('Release 28j 1?'), true);
    await v.click(v.$('[data-role="confirm-release"]'));
    assert.deepEqual(state.prompts, ['release']);
    assert.deepEqual(state.commands, []);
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

test('when the bound stage is 28j 2 the waiting row 28j 1 holds no Release…, and the header asks Release 28j 2?', async () => {
  const { source } = stubSource(withReleaseWord({ sprint: '28j', stage: '2' }));
  const v = await mount(source);
  try {
    const waiting = v.$('[data-role="waiting-row"]');
    assert.equal([...waiting.querySelectorAll('button')].some(b => b.textContent === 'Release…'), false);
    await v.click(v.$('[data-role="menu-release"]'));
    assert.equal(questionText(v).includes('Release 28j 2?'), true);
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

test('the release word exported by the view is the text release', () => {
  assert.equal(RELEASE_WORD, 'release');
});

test('Run the marked stages (3) sends the run command once from the top entry and once from the row menu, and no prompt', async () => {
  const snapshot = fixture('marked-three.json');
  const { source, state } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(v.button('Run the marked stages (3)'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'run' }], 'the top action sends the run command once');
    assert.deepEqual(state.prompts, [], 'the top action sends no prompt');
    await v.click(v.$('[data-role="row-run-marked"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'run' }, { name: 'run' }], 'the row menu entry sends the run command once more');
    assert.deepEqual(state.prompts, [], 'the row menu entry sends no prompt');
  } finally { v.unmount(); }
});

test('a refused run shows Refused with the reason from the engine', async () => {
  const { source } = stubSource(fixture('marked-three.json'), [{ ok: false, refused: 'the run is paused' }]);
  const v = await mount(source);
  try {
    await v.click(v.button('Run the marked stages (3)'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.match(v.text(), /Refused: the run is paused/);
  } finally { v.unmount(); }
});

test('Start a sprint on the empty start prompts the chat with the exact text', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.button('Start a sprint'));
    assert.deepEqual(state.prompts, ['Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).']);
  } finally { v.unmount(); }
});

const { IMPORT_PROMPT, STARTUP_PROMPT } = await import('../dist/index.js');

test('the exact text of IMPORT_PROMPT and STARTUP_PROMPT is pinned, and the three empty-page texts differ', () => {
  assert.equal(IMPORT_PROMPT, 'Import the existing sprints of this project: list every sprint folder in the plans folder that holds a working document, and call the project tool (action sprint_found) once for each sprint. For 28h-bugfixes, 28i and 28k pass its stages, audits and sign-offs; for an older sprint pass its documents only. Name every document you could not read.');
  assert.equal(STARTUP_PROMPT, 'Write a start-up document with me: ask me what the project is to do and which sprints it needs, write the document, then cut it into sprints with the project tool (action sprint_add, startupDocument = the path of the document), one call for each sprint it names.');
  assert.notEqual(IMPORT_PROMPT, STARTUP_PROMPT);
  assert.notEqual(IMPORT_PROMPT, 'Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).');
  assert.notEqual(STARTUP_PROMPT, 'Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).');
});

test('Import existing sprints… sends IMPORT_PROMPT once as a prompt and no command', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="import-existing"]'));
    assert.deepEqual(state.prompts, [IMPORT_PROMPT]);
    assert.deepEqual(state.commands, []);
  } finally { v.unmount(); }
});

test('New start-up document sends STARTUP_PROMPT once as a prompt and no command', async () => {
  const { source, state } = stubSource(fixture('empty.json'));
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="new-startup-document"]'));
    assert.deepEqual(state.prompts, [STARTUP_PROMPT]);
    assert.deepEqual(state.commands, []);
  } finally { v.unmount(); }
});

const withoutPlansFolder = () => { const s = structuredClone(fixture('empty.json')); s.plansFolder = null; return s; };

test('Choose plans folder… sends nothing; resolved with a path it shows the chosen line with the last segment', async () => {
  const { source, state } = stubSource(withoutPlansFolder());
  let asked = 0;
  source.choosePlansFolder = async () => { asked++; return '/home/me/plans/jawata-plans'; };
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    assert.equal(asked, 1, 'the chooser is called once');
    assert.deepEqual(state.commands, []);
    assert.deepEqual(state.prompts, []);
    assert.equal(v.$('[data-role="plans-folder-chosen"]').textContent, "Plans folder chosen: jawata-plans · used from jawata's next start");
  } finally { v.unmount(); }
});

test('the chosen line takes the last segment of a path ending in "/" or of a backslash path', async () => {
  for (const [path, name] of [['/home/me/plans/my-plans/', 'my-plans'], ['C:\\work\\my-plans', 'my-plans']]) {
    const { source } = stubSource(withoutPlansFolder());
    source.choosePlansFolder = async () => path;
    const v = await mount(source);
    try {
      await v.click(v.$('[data-role="choose-plans-folder"]'));
      assert.equal(v.$('[data-role="plans-folder-chosen"]').textContent, `Plans folder chosen: ${name} · used from jawata's next start`);
    } finally { v.unmount(); }
  }
});

test('a chooser resolved with null changes nothing: no chosen line', async () => {
  const { source } = stubSource(withoutPlansFolder());
  source.choosePlansFolder = async () => null;
  const v = await mount(source);
  try {
    await v.click(v.$('[data-role="choose-plans-folder"]'));
    assert.equal(v.$('[data-role="plans-folder-chosen"]'), null);
  } finally { v.unmount(); }
});

// One open question at a time: the question text is in data-role "question-text", Confirm and Cancel beside it.
const questionOf = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;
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

test('Close sprint on the open 28i: one click sends nothing, Confirm sends close_sprint once', async () => {
  const { source, state } = stubSource(importFound());
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28i').querySelector('[data-role="close-sprint"]'));
    assert.deepEqual(state.commands, []);
    assert.equal(questionOf(v), 'Close 28i?');
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'close_sprint', arguments: { sprint: '28i' } }]);
  } finally { v.unmount(); }
});

test('Sign off import of 28h reads the exact question, Cancel sends nothing, Confirm sends sign_import once', async () => {
  const { source, state } = stubSource(importFound());
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    assert.equal(questionOf(v), 'Sign off the import of 28h? It signs: R1-spec-audit.md (round 1, SIGN-OFF), R2-spec-audit.md (round 2, REFUSE).');
    assert.deepEqual(state.commands, []);
    await v.click(v.$('[data-role="cancel-question"]'));
    assert.deepEqual(state.commands, []);
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    await v.click(v.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands, [{ name: 'sign_import', arguments: { sprint: '28h' } }]);
  } finally { v.unmount(); }
});

test('the sign-off question of an imported sprint with no waiting audit reads No audit is waiting for it', async () => {
  const snapshot = importFound();
  snapshot.sprints.find(s => s.name === '28h').audits = [];
  const { source } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    assert.equal(questionOf(v), 'Sign off the import of 28h? No audit is waiting for it.');
  } finally { v.unmount(); }
});

test('Add audit from file on 28h opens the question, the click sends nothing, Confirm sends round 3 once', async () => {
  const snapshot = importFound();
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
  const { source, state } = stubSource(importFound());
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
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.match(v.text(), /Refused: only he may/);
    await v.click(v.row('2').querySelector('[data-role="release-no"]'));
    assert.doesNotMatch(v.text(), /Refused: only he may/);
  } finally { v.unmount(); }
});

test('a command that rejects shows The command could not be sent with the reason', async () => {
  const { source } = stubSource(fixture('marked-two.json'), [new Error('the engine is gone')]);
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.match(v.text(), /The command could not be sent: the engine is gone/);
  } finally { v.unmount(); }
});

test('after a click the stage rows are unchanged until the engine news arrives and a new snapshot is read', async () => {
  const snapshot = fixture('marked-two.json');
  const { source, state, notify } = stubSource(snapshot);
  const v = await mount(source);
  try {
    await v.click(v.row('2').querySelector('[data-role="mark"]'));
    assert.equal(state.commands.length, 1);
    assert.equal(v.row('2').querySelector('[data-role="mark"]').checked, false, 'the row is not changed by the command answer');
    const changed = structuredClone(snapshot);
    changed.sprints[0].stages[1].mark = true;
    state.snapshot = changed;
    notify();
    await flush();
    assert.equal(v.row('2').querySelector('[data-role="mark"]').checked, true, 'after the news the page shows the new snapshot');
  } finally { v.unmount(); }
});
