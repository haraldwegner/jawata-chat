// The installation wizard with no engine: when javaStatus fails, one line says jawata is not installed or not running, the part errors are
// hidden, and the raw messages live only in the mouseover (the title attribute) of that line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;

const { mountScreen } = await import('../dist/index.js');
const { noEngineLine } = await import('../dist/wizard-model.js');

const LINE = 'jawata is not installed or not running';
const JAVA_MESSAGE = 'javaStatus: the studio door was not found';

function wizardHost(over = {}) {
  const asked = [];
  const base = {
    asked,
    theme: () => 'light',
    javaStatus: async () => ({ found: true, version: '21.0.2', folder: '/usr/lib/jvm/java-21', minimum: 21, met: true }),
    licenseStatus: async () => ({ summary: 'Licensed under the MIT licence.' }),
    languageVerticals: async () => ({ verticals: [], others: [] }),
    editorTheme: async () => 'Dark Modern',
    getDashboard: async () => ({ workspaceRuntimeSettings: [] }),
    conversationBrains: async () => [],
    brainsStatus: async () => [],
    downloadOrUpdateJawata: async () => { asked.push('downloadOrUpdateJawata'); return null; },
    ideUpdate: async () => { asked.push('ideUpdate'); return null; },
    adapterInstall: async () => null,
    brainProbe: async () => null,
    setWorkspacePlansFolder: async () => null,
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

function mountWizard(host) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const handle = mountScreen(root, host, 'wizard');
  return { root, handle };
}

/** The deepest element whose whole text is the given text. */
const elementWithText = (root, text) => [...root.querySelectorAll('*')].filter(e => e.textContent.trim() === text).pop();
const buttonNamed = (root, text) => [...root.querySelectorAll('button')].find(button => button.textContent.trim() === text);

test('with javaStatus failing, the wizard shows the line jawata is not installed or not running and the Install or update jawata button', async () => {
  const host = wizardHost({ javaStatus: async () => { throw new Error(JAVA_MESSAGE); } });
  const { root, handle } = mountWizard(host);
  await until(() => elementWithText(root, LINE), 'the no-engine line');
  assert.ok(buttonNamed(root, 'Install or update jawata'), 'the Install or update jawata button is shown');
  handle.unmount();
  root.remove();
});

test('with javaStatus failing, no visible text names javaStatus, the studio door or JAWATA_URL, and the raw message is in the title of the line', async () => {
  const host = wizardHost({ javaStatus: async () => { throw new Error(JAVA_MESSAGE); } });
  const { root, handle } = mountWizard(host);
  await until(() => elementWithText(root, LINE), 'the no-engine line');
  await new Promise(resolve => setTimeout(resolve, 50));
  for (const name of ['javaStatus', 'studio door', 'JAWATA_URL']) {
    assert.ok(!root.textContent.includes(name), `${name} is on the page`);
  }
  assert.ok(elementWithText(root, LINE).getAttribute('title').includes(JAVA_MESSAGE), 'the raw message is not in the title of the line');
  handle.unmount();
  root.remove();
});

test('with javaStatus failing, a failing licenseStatus, languageVerticals or getDashboard adds no screen-error paragraph', async () => {
  const host = wizardHost({
    javaStatus: async () => { throw new Error(JAVA_MESSAGE); },
    licenseStatus: async () => { throw new Error('no licence file'); },
    languageVerticals: async () => { throw new Error('no vertical list'); },
    getDashboard: async () => { throw new Error('no dashboard'); },
  });
  const { root, handle } = mountWizard(host);
  await until(() => elementWithText(root, LINE), 'the no-engine line');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(root.querySelectorAll('.screen-error').length, 0, 'a part error is drawn while the line shows');
  handle.unmount();
  root.remove();
});

test('with javaStatus succeeding and licenseStatus failing, no line is drawn and the licence failure paragraph is drawn as before', async () => {
  const host = wizardHost({ licenseStatus: async () => { throw new Error('no licence file'); } });
  const { root, handle } = mountWizard(host);
  await until(() => root.textContent.includes('Licensing: no licence file'), 'the licence failure');
  assert.equal(elementWithText(root, LINE), undefined, 'the no-engine line is drawn although javaStatus succeeded');
  assert.ok(root.querySelector('.screen-error'), 'the licence failure is not in a screen-error paragraph');
  handle.unmount();
  root.remove();
});

test('noEngineLine answers null when the javaStatus message is empty, and the line plus the mouseover text otherwise', () => {
  assert.equal(noEngineLine('', ['Licensing: no licence file']), null);
  assert.deepEqual(noEngineLine(JAVA_MESSAGE, ['Licensing: no licence file']), {
    line: LINE,
    title: `${JAVA_MESSAGE}\nLicensing: no licence file`,
  });
});
