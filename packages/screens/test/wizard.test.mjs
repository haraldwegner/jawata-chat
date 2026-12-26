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
function wizardHost(over = {}) {
  const asked = [];
  const state = { clangd: false };
  const base = {
    asked,
    theme: () => 'light',
    javaStatus: async () => ({ found: '21.0.2', minimum: '21' }),
    licenseStatus: async () => ({ summary: 'Licensed under the MIT licence.' }),
    languageVerticals: async () => {
      asked.push('languageVerticals');
      const prerequisite = { id: 'clangd', label: 'clangd 20 or newer', met: state.clangd, installable: true };
      return { verticals: [{ id: 'cpp', label: 'C++', prerequisite }], others: [{ id: 'rust', label: 'Rust' }] };
    },
    editorTheme: async () => 'Dark Modern',
    getDashboard: async () => ({ workspaceRuntimeSettings: [{ workspaceName: 'alpha', plansFolder: null }] }),
    conversationBrains: async () => [],
    brainsStatus: async () => [],
    downloadOrUpdateJawata: async () => { asked.push('downloadOrUpdateJawata'); return null; },
    ideUpdate: async () => { asked.push('ideUpdate'); return null; },
    adapterInstall: async id => { asked.push(`adapterInstall:${id}`); return null; },
    brainProbe: async (id, model) => {
      asked.push(`brainProbe:${id}:${model}`);
      return { brain: id, ok: true, answer: 'OK', modelsUsed: [], costUsd: null, seconds: 1, error: null, loginCommand: `${id} login` };
    },
    clangdInstall: async () => { asked.push('clangdInstall'); state.clangd = true; return null; },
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

test('mounting the wizard shows the six headings in order', async () => {
  const { root, handle } = mountWizard(wizardHost());
  await until(() => root.textContent.includes('Theme: Dark Modern'), 'the Defaults part');
  const headings = [...root.querySelectorAll('h3')].map(h => h.textContent.trim());
  assert.deepEqual(headings, HEADINGS);
  handle.unmount();
  root.remove();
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

test('the Java part shows the sentence for each answer, and marks the failing two as attention', async () => {
  const cases = [
    [{ found: '21.0.2', minimum: '21' }, 'Java 21.0.2 found; the minimum is 21.', false],
    [{ found: '17', minimum: '21' }, 'Java 17 is below the minimum 21.', true],
    [{ found: null, minimum: '21' }, 'Java is missing; the minimum is 21.', true],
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

test('the Languages part shows the unmet prerequisite, Download asks clangdInstall once and reads the verticals again, both checkbox groups exist, and ticking asks nothing', async () => {
  const host = wizardHost();
  const { root, handle } = mountWizard(host);
  await until(() => buttonNamed(root, 'Download clangd 20 or newer'), 'the Download button');
  assert.ok(root.textContent.includes('needs clangd 20 or newer: not met'), 'the unmet prerequisite is named');
  assert.ok(root.textContent.includes('Language verticals'), 'the verticals group is there');
  assert.ok(root.textContent.includes('Other languages (the horizontal part only)'), 'the other languages group is there');
  const readsBefore = host.asked.filter(x => x === 'languageVerticals').length;
  buttonNamed(root, 'Download clangd 20 or newer').click();
  await until(() => host.asked.includes('clangdInstall'), 'the clangd call');
  await until(() => !root.textContent.includes('needs clangd 20 or newer: not met'), 'the sentence gone');
  assert.equal(host.asked.filter(x => x === 'clangdInstall').length, 1);
  assert.ok(host.asked.filter(x => x === 'languageVerticals').length > readsBefore, 'languageVerticals is read again');
  const boxes = root.querySelectorAll('label input[type="checkbox"]');
  assert.equal(boxes.length, 2, 'one checkbox per vertical and per other language');
  const before = host.asked.length;
  boxes[0].click();
  assert.equal(host.asked.length, before, 'ticking asks nothing of the port');
  handle.unmount();
  root.remove();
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
  await until(() => root.textContent.includes('Java 21.0.2 found; the minimum is 21.'), 'the Java part');
  assert.deepEqual([...root.querySelectorAll('h3')].map(h => h.textContent.trim()), HEADINGS);
  handle.unmount();
  root.remove();
});
