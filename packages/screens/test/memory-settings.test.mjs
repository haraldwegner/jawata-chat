// The Memory screen's settings section: the roots and the store settings of the dashboard, on a fake host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();

const { mountScreen } = await import('../dist/index.js');

const stats = () => ({
  total: 3,
  store: { file: '/home/someone/.local/share/jawata/experience.mv.db', bytes: 2048 },
  by_lane: { code: 3 },
  catalogue: { byNamespace: {}, cures: { declared: 0, unresolved: 0 } },
  describing: { describedPerBundle: {}, describedAreas: [] },
});
const status = () => ({ mode: 'shared', stats: stats() });

/** The dashboard's settings as the Svelte copy takes them: the eleven kept keys and the five it edits. */
const SETTINGS = {
  updatePolicy: 'notify',
  autoCheckForUpdates: true,
  dataRoot: '/data',
  globalRuntimeSource: 'bundled',
  useSystemTray: true,
  autostartOnBoot: false,
  mcpClientPaths: ['/clients/a.json'],
  mcpMergeMode: 'merge',
  mcpBackupBeforeWrite: true,
  deployTargets: ['claude'],
  releaseRepo: 'jawata/jawata',
  autoSeedOnDeploy: false,
  experienceStoreMode: 'shared',
  memoryRoots: ['/docs/a'],
  experienceBackupDepth: null,
  experienceStoriesDir: null,
};
const KEPT = ['updatePolicy', 'autoCheckForUpdates', 'dataRoot', 'globalRuntimeSource', 'useSystemTray', 'autostartOnBoot',
  'mcpClientPaths', 'mcpMergeMode', 'mcpBackupBeforeWrite', 'deployTargets', 'releaseRepo'];

/**
 * A host that answers from the status and the dashboard and records what it was asked. `pick` is what openDialog answers;
 * `saveFails` makes updateSettings throw; `noDashboard` leaves getDashboard out of the host.
 */
function settingsHost({ pick = '/docs/b', saveFails = false, noDashboard = false } = {}) {
  const asked = [];
  const host = {
    asked,
    theme: () => 'light',
    knowledgeStatus: async () => { asked.push('knowledgeStatus'); return status(); },
    experienceVerb: async (verb) => { asked.push(`experienceVerb ${verb}`); return {}; },
    saveDialog: async () => null,
    openDialog: async (options) => { asked.push(['openDialog', options]); return pick; },
    updateSettings: async (input) => {
      asked.push(['updateSettings', JSON.parse(JSON.stringify(input))]);
      if (saveFails) { throw new Error('disk full'); }
      return null;
    },
  };
  if (!noDashboard) {
    host.getDashboard = async () => { asked.push('getDashboard'); return { settings: structuredClone(SETTINGS) }; };
  }
  return host;
}

async function until(condition, what = 'the screen to settle') {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const mounted = async (host) => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, host, 'memory');
  await until(() => root.textContent.includes('entries'), 'the store to be read');
  await until(() => root.textContent.includes('/docs/a') || root.textContent.includes('Could not read the settings.'), 'the settings to be read');
  return root;
};

const buttonNamed = (root, words) => [...root.querySelectorAll('button')].find(one => one.textContent === words);
const labelled = (root, words) => [...root.querySelectorAll('label')].find(one => one.textContent.includes(words)).querySelector('input, select');
const rootRow = (root, path) => [...root.querySelectorAll('li')].find(one => one.textContent.startsWith(path));

const typeInto = (element, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(element, value);
  element.dispatchEvent(new window.Event('input', { bubbles: true }));
};

test('the settings section shows the dashboard roots, store mode, auto-seed box and the two fields as read', async () => {
  const root = await mounted(settingsHost());
  assert.match(root.textContent, /Memory sources and store settings/);
  assert.ok(rootRow(root, '/docs/a'), 'the root of the dashboard is listed');
  assert.equal(labelled(root, 'Store mode').value, 'shared');
  assert.equal(labelled(root, 'Auto-seed on deploy').checked, false);
  assert.equal(labelled(root, 'Memory-store backup copies').value, '');
  assert.equal(labelled(root, 'Story export folder').value, '');
  assert.equal(labelled(root, 'Story export folder').placeholder, "the store's own story folder");
  assert.equal(labelled(root, 'Memory-store backup copies').placeholder, 'engine default');
});

test('Add… asks openDialog once for a directory and joins the picked folder; a folder already listed is not added twice', async () => {
  const host = settingsHost();
  const root = await mounted(host);
  buttonNamed(root, 'Add…').click();
  await until(() => rootRow(root, '/docs/b'), 'the picked folder to join the list');
  const dialogs = host.asked.filter(one => Array.isArray(one) && one[0] === 'openDialog');
  assert.equal(dialogs.length, 1);
  assert.deepEqual(dialogs[0][1], { title: 'Add memory root folder', directory: true });

  const again = settingsHost({ pick: '/docs/a' });
  const twice = await mounted(again);
  buttonNamed(twice, 'Add…').click();
  await until(() => again.asked.some(one => Array.isArray(one) && one[0] === 'openDialog'), 'the dialog to be asked');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal([...twice.querySelectorAll('li')].filter(one => one.textContent.startsWith('/docs/a')).length, 1);
});

test('the ✕ of a root removes it from the list and asks nothing of the port', async () => {
  const host = settingsHost();
  const root = await mounted(host);
  const before = host.asked.length;
  rootRow(root, '/docs/a').querySelector('button').click();
  await until(() => !rootRow(root, '/docs/a'), 'the root to leave the list');
  assert.deepEqual(host.asked.slice(before), []);
});

test('Save settings is disabled until something changed, then asks updateSettings once with the eleven kept keys and the edited five', async () => {
  const host = settingsHost();
  const root = await mounted(host);
  assert.equal(buttonNamed(root, 'Save settings').disabled, true);
  buttonNamed(root, 'Add…').click();
  await until(() => rootRow(root, '/docs/b'), 'the picked folder to join the list');
  assert.equal(buttonNamed(root, 'Save settings').disabled, false);
  typeInto(labelled(root, 'Story export folder'), '  /stories  ');
  buttonNamed(root, 'Save settings').click();
  await until(() => host.asked.some(one => Array.isArray(one) && one[0] === 'updateSettings'), 'the save to be asked');
  const saves = host.asked.filter(one => Array.isArray(one) && one[0] === 'updateSettings');
  assert.equal(saves.length, 1);
  const input = saves[0][1];
  assert.deepEqual(input.memoryRoots, ['/docs/a', '/docs/b']);
  assert.equal(input.experienceStoreMode, 'shared');
  assert.equal(input.experienceBackupDepth, 0, 'an empty backup field saves 0');
  assert.equal(input.experienceStoriesDir, '/stories', 'the story folder is saved trimmed');
  for (const key of KEPT) {
    assert.deepEqual(input[key], SETTINGS[key], `${key} is the dashboard's`);
  }
});

test('a backup-copies field holding a number is saved as that number', async () => {
  const host = settingsHost();
  const root = await mounted(host);
  buttonNamed(root, 'Add…').click();
  await until(() => rootRow(root, '/docs/b'), 'the picked folder to join the list');
  typeInto(labelled(root, 'Memory-store backup copies'), '7');
  buttonNamed(root, 'Save settings').click();
  await until(() => host.asked.some(one => Array.isArray(one) && one[0] === 'updateSettings'), 'the save to be asked');
  const input = host.asked.find(one => Array.isArray(one) && one[0] === 'updateSettings')[1];
  assert.equal(input.experienceBackupDepth, 7);
});

test('a backup-copies value that is not a whole number from 1 to 500 asks nothing and says why', async () => {
  for (const value of ['0', '501', '2.5']) {
    const host = settingsHost();
    const root = await mounted(host);
    buttonNamed(root, 'Add…').click();
    await until(() => rootRow(root, '/docs/b'), 'the picked folder to join the list');
    typeInto(labelled(root, 'Memory-store backup copies'), value);
    buttonNamed(root, 'Save settings').click();
    await until(() => root.textContent.includes('Backup copies must be a whole number from 1 to 500, or empty for the engine\'s default.'), `the refusal for ${value}`);
    assert.equal(host.asked.filter(one => Array.isArray(one) && one[0] === 'updateSettings').length, 0, `${value} asks nothing`);
  }
});

test('a failing updateSettings says its error in the settings section and keeps Save enabled', async () => {
  const host = settingsHost({ saveFails: true });
  const root = await mounted(host);
  buttonNamed(root, 'Add…').click();
  await until(() => rootRow(root, '/docs/b'), 'the picked folder to join the list');
  buttonNamed(root, 'Save settings').click();
  await until(() => root.textContent.includes('disk full'), 'the save error to show');
  assert.equal(buttonNamed(root, 'Save settings').disabled, false);
});

test('a host with no getDashboard keeps the rest of the screen working and says the settings could not be read', async () => {
  const root = await mounted(settingsHost({ noDashboard: true }));
  assert.match(root.textContent, /entries/, 'the knowledge status still shows');
  await until(() => root.textContent.includes('Could not read the settings.'), 'the settings failure to be said');
  assert.match(root.textContent, /Memory sources and store settings/);
});
