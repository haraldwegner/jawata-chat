// The installation wizard screen, mounted on a fake host with JSDOM: its six parts, their buttons and their failures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;

const { mountScreen, probeSentence } = await import('../dist/index.js');

const HEADINGS = ['jawata', 'Java', 'Agent programs', 'Licensing', 'Languages', 'Defaults'];

/** A fake host that records what the screen asks; each answer can be changed by the test through `over`. */
const UNMET_CLANGD = { id: 'clangd', label: 'clangd 20 or newer', met: false, version: null, folder: null, missing: 'Install clangd 20 or newer and put it on the PATH.' };

function wizardHost(over = {}) {
  const asked = [];
  const base = {
    asked,
    theme: () => 'light',
    javaStatus: async () => ({ found: true, version: '21.0.2', folder: '/usr/lib/jvm/java-21', minimum: 21, met: true }),
    licenseStatus: async () => ({ summary: 'Licensed under the MIT licence.' }),
    languageVerticals: async () => {
      asked.push('languageVerticals');
      return { verticals: [{ id: 'cpp', label: 'C++', prerequisite: UNMET_CLANGD }], others: [{ id: 'rust', label: 'Rust' }] };
    },
    editorTheme: async () => 'Dark Modern',
    getDashboard: async () => ({ workspaceRuntimeSettings: [{ workspaceName: 'alpha', plansFolder: null }] }),
    conversationBrains: async () => [],
    brainsStatus: async () => [],
    downloadOrUpdateJawata: async () => { asked.push('downloadOrUpdateJawata'); return null; },
    ideUpdate: async () => { asked.push('ideUpdate'); return null; },
    studioInstall: async () => { asked.push('studioInstall'); return null; },
    adapterInstall: async id => { asked.push(`adapterInstall:${id}`); return null; },
    brainProbe: async (id, model) => {
      asked.push(`brainProbe:${id}:${model}`);
      return { brain: id, ok: true, answer: 'OK', modelsUsed: [], costUsd: null, seconds: 1, error: null, loginCommand: `${id} login` };
    },
    setWorkspacePlansFolder: async (name, folder) => { asked.push(`setWorkspacePlansFolder:${name}:${folder}`); return null; },
  };
  return { ...base, ...over };
}

async function until(condition, what) {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** Mounts the wizard into a new root of the document; the caller unmounts it. */
function mountWizard(host) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const handle = mountScreen(root, host, 'wizard');
  return { root, handle };
}

const buttonNamed = (root, text) => [...root.querySelectorAll('button')].find(button => button.textContent.trim() === text);
/** The deepest element whose whole text is the given text (the last in document order among those). */
const elementWithText = (root, text) => [...root.querySelectorAll('*')].filter(e => e.textContent.trim() === text).pop();

/** Sets a controlled input's value the way a person's typing does, so the screen's state sees it. */
function typeInto(element, value) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
  element.dispatchEvent(new window.Event('input', { bubbles: true }));
}

const SHOWN_WITHOUT_BRAIN = ['jawata', 'Java', 'Licensing', 'Languages', 'Defaults'];

const headingsOf = root => [...root.querySelectorAll('h3')].map(h => h.textContent.trim());

test('mounting the wizard with no agent program shows the five headings in order, without Agent programs', async () => {
  const { root, handle } = mountWizard(wizardHost());
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the Defaults part');
  assert.deepEqual(headingsOf(root), SHOWN_WITHOUT_BRAIN);
  handle.unmount();
  root.remove();
});

test('with an agent program the six headings are in order, Agent programs included', async () => {
  const host = wizardHost({
    conversationBrains: async () => [{ id: 'claude', label: 'Claude Code', ready: true }],
    brainsStatus: async () => [{ id: 'claude', loginCommand: null }],
  });
  const { root, handle } = mountWizard(host);
  await until(() => buttonNamed(root, 'Test Claude Code'), 'the agent row');
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the Defaults part');
  assert.deepEqual(headingsOf(root), HEADINGS);
  handle.unmount();
  root.remove();
});

test('when licenseStatus and languageVerticals fail with no content, their headings are absent and each part still shows its message', async () => {
  const host = wizardHost({
    licenseStatus: async () => { throw new Error('licence probe broke'); },
    languageVerticals: async () => { throw new Error('languages probe broke'); },
  });
  const { root, handle } = mountWizard(host);
  await until(() => root.textContent.includes('Licensing: licence probe broke'), 'the licence message');
  await until(() => root.textContent.includes('Languages: languages probe broke'), 'the languages message');
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the Defaults part');
  assert.deepEqual(headingsOf(root), ['jawata', 'Java', 'Defaults']);
  handle.unmount();
  root.remove();
});

test('when javaStatus fails with no content, the Java heading is absent and the no-engine line is shown', async () => {
  const host = wizardHost({ javaStatus: async () => { throw new Error('java probe broke'); } });
  const { root, handle } = mountWizard(host);
  await until(() => root.textContent.includes('jawata is not installed or not running'), 'the no-engine line');
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the Defaults part');
  assert.equal(headingsOf(root).includes('Java'), false, 'no Java heading while Java has no content');
  handle.unmount();
  root.remove();
});

test('while licenseStatus has not answered the Licensing heading is absent, and once it has the heading is present', async () => {
  const host = wizardHost({ licenseStatus: () => new Promise(() => {}) });
  const { root, handle } = mountWizard(host);
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the Defaults part');
  assert.equal(headingsOf(root).includes('Licensing'), false, 'no Licensing heading while the licence is pending');
  handle.unmount();
  root.remove();

  const loaded = mountWizard(wizardHost());
  await until(() => loaded.root.textContent.includes('Licensed under the MIT licence.'), 'the licence summary');
  assert.equal(headingsOf(loaded.root).includes('Licensing'), true, 'the Licensing heading is present once it has content');
  loaded.handle.unmount();
  loaded.root.remove();
});

test('the jawata part asks downloadOrUpdateJawata once and ideUpdate once, and then shows Done.', async () => {
  const host = wizardHost();
  const { root, handle } = mountWizard(host);
  await until(() => buttonNamed(root, 'Install or update jawata'), 'the jawata part');
  buttonNamed(root, 'Install or update jawata').click();
  await until(() => host.asked.includes('downloadOrUpdateJawata'), 'the install call');
  buttonNamed(root, 'Update the IDE').click();
  await until(() => host.asked.includes('ideUpdate'), 'the IDE update call');
  await until(() => root.textContent.includes('Done.'), 'Done.');
  assert.equal(host.asked.filter(x => x === 'downloadOrUpdateJawata').length, 1);
  assert.equal(host.asked.filter(x => x === 'ideUpdate').length, 1);
  handle.unmount();
  root.remove();
});

test('the jawata part has an Install or update the studio button titled with its sentence; a click asks studioInstall once and shows Done., and asks neither downloadOrUpdateJawata nor ideUpdate', async () => {
  const host = wizardHost();
  const { root, handle } = mountWizard(host);
  await until(() => buttonNamed(root, 'Install or update the studio'), 'the studio button');
  const studio = buttonNamed(root, 'Install or update the studio');
  assert.equal(studio.getAttribute('title'), 'Downloads the jawata studio for this computer, or updates it when it is already installed, and sets jawataChat.studio.');
  studio.click();
  await until(() => host.asked.includes('studioInstall'), 'the studio install call');
  await until(() => root.textContent.includes('Done.'), 'Done.');
  assert.equal(host.asked.filter(x => x === 'studioInstall').length, 1);
  assert.equal(host.asked.includes('downloadOrUpdateJawata'), false, 'the studio click does not ask downloadOrUpdateJawata');
  assert.equal(host.asked.includes('ideUpdate'), false, 'the studio click does not ask ideUpdate');
  handle.unmount();
  root.remove();
});

test('the Java part shows the sentence for each answer, and marks the failing two as attention', async () => {
  const cases = [
    [{ found: true, version: '21.0.2', folder: '/usr/lib/jvm/java-21', minimum: 21, met: true }, 'Java 21.0.2 found at /usr/lib/jvm/java-21; the minimum is 21.', false],
    [{ found: true, version: '17', folder: '/usr/lib/jvm/java-17', minimum: 21, met: false }, 'Java 17 found at /usr/lib/jvm/java-17 is below the minimum 21.', true],
    [{ found: false, version: null, folder: null, minimum: 21, met: false }, 'Java is missing; the minimum is 21.', true],
  ];
  for (const [answer, sentence, attention] of cases) {
    const { root, handle } = mountWizard(wizardHost({ javaStatus: async () => answer }));
    await until(() => elementWithText(root, sentence), sentence);
    assert.equal(elementWithText(root, sentence).classList.contains('screen-attention'), attention, sentence);
    handle.unmount();
    root.remove();
  }
});

test('an agent program not ready shows missing, its login command and Install adapter, which asks adapterInstall once; a ready one shows Update adapter; Test asks brainProbe and shows the probe sentence', async () => {
  const probeOf = { brain: 'codex', ok: true, answer: 'OK', modelsUsed: [], costUsd: null, seconds: 1, error: null, loginCommand: 'codex login' };
  const host = wizardHost({
    conversationBrains: async () => [
      { id: 'codex', label: 'Codex', ready: false, install: 'npm install -g codex' },
      { id: 'claude-code', label: 'Claude Code', ready: true, install: null },
    ],
    brainsStatus: async () => [{ id: 'codex', label: 'Codex', installed: false, login: 'notLoggedIn', reason: null, loginCommand: 'codex login' }],
    brainProbe: async (id, model) => { host.asked.push(`brainProbe:${id}:${model}`); return probeOf; },
  });
  const { root, handle } = mountWizard(host);
  await until(() => buttonNamed(root, 'Install adapter'), 'the agent rows');
  assert.ok(root.textContent.includes('missing'), 'the not ready brain shows missing');
  assert.ok(root.textContent.includes('login: codex login'), 'the not ready brain shows its login command');
  assert.ok(buttonNamed(root, 'Update adapter'), 'the ready brain shows Update adapter');
  buttonNamed(root, 'Install adapter').click();
  await until(() => host.asked.includes('adapterInstall:codex'), 'the adapter call');
  assert.equal(host.asked.filter(x => x === 'adapterInstall:codex').length, 1);
  buttonNamed(root, 'Test Codex').click();
  await until(() => host.asked.includes('brainProbe:codex:null'), 'the probe call');
  await until(() => root.textContent.includes(probeSentence(probeOf, 'Codex')), 'the probe sentence');
  assert.equal(host.asked.filter(x => x === 'brainProbe:codex:null').length, 1);
  handle.unmount();
  root.remove();
});

test('the Licensing part shows the summary of licenseStatus', async () => {
  const { root, handle } = mountWizard(wizardHost());
  await until(() => root.textContent.includes('Licensed under the MIT licence.'), 'the licence summary');
  handle.unmount();
  root.remove();
});

/** A host whose C++ vertical carries the given prerequisite answer. */
const withPrerequisite = prerequisite => wizardHost({
  languageVerticals: async () => ({ verticals: [{ id: 'cpp', label: 'C++', prerequisite }], others: [{ id: 'rust', label: 'Rust' }] }),
});

test('the Languages part with nothing found shows the unmet sentence with its missing text, both groups and two boxes, and ticking asks nothing', async () => {
  const host = withPrerequisite(UNMET_CLANGD);
  const { root, handle } = mountWizard(host);
  const sentence = 'needs clangd 20 or newer: not met. Install clangd 20 or newer and put it on the PATH.';
  await until(() => elementWithText(root, sentence), 'the unmet sentence');
  assert.ok(root.textContent.includes('Language verticals'), 'the verticals group is there');
  assert.ok(root.textContent.includes('Other languages (the horizontal part only)'), 'the other languages group is there');
  const boxes = root.querySelectorAll('label input[type="checkbox"]');
  assert.equal(boxes.length, 2, 'one checkbox per vertical and per other language');
  const before = host.asked.length;
  boxes[0].click();
  assert.equal(host.asked.length, before, 'ticking asks nothing of the port');
  handle.unmount();
  root.remove();
});

test('the Languages part with an unmet version shows the sentence with the version found and its folder', async () => {
  const host = withPrerequisite({ id: 'clangd', label: 'clangd 20 or newer', met: false, version: '19.1.0', folder: '/usr/bin/clangd', missing: 'clangd 19.1.0 is older than 20.' });
  const { root, handle } = mountWizard(host);
  const sentence = 'needs clangd 20 or newer: not met. clangd 19.1.0 is older than 20. Found version 19.1.0 at /usr/bin/clangd.';
  await until(() => elementWithText(root, sentence), 'the version sentence');
  handle.unmount();
  root.remove();
});

test('the Languages part with a met prerequisite shows met with its version and folder, and no not met', async () => {
  const host = withPrerequisite({ id: 'clangd', label: 'clangd 20 or newer', met: true, version: '20.1.0', folder: '/usr/bin/clangd', missing: null });
  const { root, handle } = mountWizard(host);
  const sentence = 'clangd 20 or newer: met, version 20.1.0 at /usr/bin/clangd.';
  await until(() => elementWithText(root, sentence), 'the met sentence');
  assert.ok(!root.textContent.includes('not met'), 'no not met is shown');
  handle.unmount();
  root.remove();
});

test('the Java and Languages sections have no button and no download or install wording, with the prerequisite unmet and met', async () => {
  for (const host of [withPrerequisite(UNMET_CLANGD), withPrerequisite({ id: 'clangd', label: 'clangd 20 or newer', met: true, version: '20.1.0', folder: '/usr/bin/clangd', missing: null })]) {
    const { root, handle } = mountWizard(host);
    await until(() => root.textContent.includes('Other languages (the horizontal part only)'), 'the Languages part');
    const sections = [...root.querySelectorAll('section')].filter(s => ['Java', 'Languages'].includes(s.querySelector('h3')?.textContent.trim()));
    assert.equal(sections.length, 2, 'the Java and Languages sections are there');
    for (const section of sections) {
      assert.equal(section.querySelectorAll('button').length, 0, 'no button in the section');
      assert.ok(!/download|install/i.test(section.textContent.replace(UNMET_CLANGD.missing, '')), "no download or install wording in the section outside the host's own missing sentence");
    }
    assert.ok(!host.asked.some(x => /^clangd/.test(x)), 'the host was never asked a clangd call');
    handle.unmount();
    root.remove();
  }
});

test('the Defaults part shows the theme, the workspace plans folder, and Set plans folder asks with the typed text, or null when empty', async () => {
  const host = wizardHost();
  const { root, handle } = mountWizard(host);
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the theme');
  const input = root.querySelector('input:not([type="checkbox"])');
  typeInto(input, '/x/plans');
  buttonNamed(root, 'Set plans folder alpha').click();
  await until(() => host.asked.includes('setWorkspacePlansFolder:alpha:/x/plans'), 'the set call');
  assert.equal(host.asked.filter(x => x === 'setWorkspacePlansFolder:alpha:/x/plans').length, 1);
  handle.unmount();
  root.remove();

  const empty = wizardHost();
  const second = mountWizard(empty);
  await until(() => buttonNamed(second.root, 'Set plans folder alpha'), 'the empty input button');
  buttonNamed(second.root, 'Set plans folder alpha').click();
  await until(() => empty.asked.includes('setWorkspacePlansFolder:alpha:null'), 'the null call');
  second.handle.unmount();
  second.root.remove();
});

test('when licenseStatus fails the Licensing part shows its message and the other five parts still show', async () => {
  const host = wizardHost({ licenseStatus: async () => { throw new Error('no licence file'); } });
  const { root, handle } = mountWizard(host);
  await until(() => root.textContent.includes('Licensing: no licence file'), 'the licence failure');
  assert.ok(root.querySelector('.screen-error'), 'the failure is in a screen-error paragraph');
  await until(() => root.textContent.includes('Java 21.0.2 found at /usr/lib/jvm/java-21; the minimum is 21.'), 'the Java part');
  assert.deepEqual(headingsOf(root), ['jawata', 'Java', 'Languages', 'Defaults']);
  handle.unmount();
  root.remove();
});
