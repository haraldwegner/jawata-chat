// The Reporting screen's resolution half: the projects that need attention, on a fake host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
// a screen's poll must not keep the test process alive
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();

const { mountScreen } = await import('../dist/index.js');

const field = { pile: { shapes: [], silenced: false }, store: { health: 'healthy', millis: 62 } };

/** A host whose field reading is quiet; `resolution` is what resolutionStatus answers, `fails` makes it throw, `missing` leaves it out. */
function resolutionHost(resolution, { fails = false, missing = false } = {}) {
  const asked = [];
  const host = {
    asked,
    theme: () => 'dark',
    fieldStatus: async () => { asked.push('fieldStatus'); return field; },
    fieldSetSilence: async () => field,
  };
  if (!missing) {
    host.resolutionStatus = async () => {
      asked.push('resolutionStatus');
      if (fails) { throw new Error('engine down'); }
      return resolution;
    };
  }
  return host;
}

/** One reachable workspace with two projects: one with three unresolved dependencies, one that cannot be read. */
const twoProjects = [{
  workspace: 'ws-one', url: 'http://one', reachable: true, projectCount: 2, healthy: false,
  warning: 'A project of ws-one cannot be read: whole-workspace answers are incomplete.',
  projects: [
    { projectKey: 'core', projectPath: '/work/core', unresolved: 3, healthy: true, problem: 'three libraries missing', remedy: 'run the dependency resolution' },
    { projectKey: 'app', projectPath: '/work/app', unresolved: 0, healthy: false, problem: 'a source file does not parse', remedy: 'fix the syntax error' },
  ],
}];

/** One reachable, unhealthy workspace whose one project has two unresolved dependencies. */
const oneProject = [{
  workspace: 'ws-two', url: 'http://two', reachable: true, projectCount: 1, healthy: false,
  warning: 'ws-two cannot be read in full.',
  projects: [{ projectKey: 'lib', projectPath: '/work/lib', unresolved: 2, healthy: true }],
}];

/** Waits until the condition holds; a render and a promise take their own time on a busy machine. */
async function until(condition, what = 'the screen to settle') {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** Mounts the screen and waits until its field reading is shown. */
async function mounted(host) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const handle = mountScreen(root, host, 'reporting');
  await until(() => root.textContent.includes('Nothing needs a look') || root.textContent.includes('Needs a look'), 'the reading to show');
  return { root, handle };
}

/** The fold whose summary is the given words, or undefined. */
const foldTitled = (root, words) => [...root.querySelectorAll('details')].find(one => one.querySelector('summary')?.textContent === words);

test('the fold lists each project that needs attention: key, path, unresolved or cannot be read, workspace, problem and remedy', async () => {
  const { root } = await mounted(resolutionHost(twoProjects));
  await until(() => root.textContent.includes('Projects needing attention (2)'), 'the fold to show');
  const fold = foldTitled(root, 'Projects needing attention (2)');
  assert.ok(fold, 'the fold is titled with its count');
  assert.equal(fold.open, true, 'the fold is open');
  const rows = [...fold.querySelectorAll('li')];
  assert.equal(rows.length, 2);
  const [core, app] = rows.map(one => one.textContent);
  assert.match(core, /core/);
  assert.match(core, /\/work\/core/);
  assert.match(core, /3 unresolved/);
  assert.match(core, /ws-one/);
  assert.match(core, /three libraries missing/);
  assert.match(core, /run the dependency resolution/);
  assert.match(app, /app/);
  assert.match(app, /\/work\/app/);
  assert.match(app, /cannot be read/);
  assert.match(app, /ws-one/);
  assert.match(app, /a source file does not parse/);
  assert.match(app, /fix the syntax error/);
});

test('a workspace that is reachable and not healthy shows its warning in the fold', async () => {
  const { root } = await mounted(resolutionHost(oneProject));
  await until(() => root.textContent.includes('Projects needing attention (1)'), 'the fold to show');
  const fold = foldTitled(root, 'Projects needing attention (1)');
  assert.ok(fold, 'the fold is there');
  assert.match(fold.textContent, /ws-two cannot be read in full\./);
});

test('the verdict says "Needs a look:" and names the projects, in the Svelte copy\'s words', async () => {
  const two = await mounted(resolutionHost(twoProjects));
  await until(() => two.root.textContent.includes('2 projects need attention'), 'the verdict to name two projects');
  assert.match(two.root.textContent, /Needs a look: 2 projects need attention/);

  const one = await mounted(resolutionHost(oneProject));
  await until(() => one.root.textContent.includes('1 project need attention'), 'the verdict to name one project');
  assert.match(one.root.textContent, /Needs a look: 1 project need attention/);
});

test('an empty answer shows no fold and no project words', async () => {
  const { root } = await mounted(resolutionHost([]));
  await until(() => root.textContent.includes('Nothing needs a look'), 'the quiet verdict');
  assert.equal(foldTitled(root, 'Projects needing attention (0)'), undefined);
  assert.doesNotMatch(root.textContent, /Projects needing attention/);
  assert.doesNotMatch(root.textContent, /need attention/);
});

test('a resolution host that fails, and a host with none, keep the screen working with no fold and no error line', async () => {
  const failing = resolutionHost(twoProjects, { fails: true });
  const { root: failed } = await mounted(failing);
  await until(() => failing.asked.includes('resolutionStatus'), 'the resolution to be asked');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.match(failed.textContent, /Nothing needs a look/);
  assert.equal(foldTitled(failed, 'Projects needing attention (2)'), undefined);
  assert.doesNotMatch(failed.textContent, /engine down/);
  assert.doesNotMatch(failed.textContent, /Could not read the failure recording/);

  const missing = resolutionHost(twoProjects, { missing: true });
  const { root: absent } = await mounted(missing);
  assert.match(absent.textContent, /Nothing needs a look/);
  assert.equal(foldTitled(absent, 'Projects needing attention (2)'), undefined);
  assert.doesNotMatch(absent.textContent, /Could not read the failure recording/);
});

test('resolutionStatus is asked once on mount and not again by a refresh of the screen', async () => {
  const host = resolutionHost(twoProjects);
  const { root, handle } = await mounted(host);
  await until(() => root.textContent.includes('Projects needing attention (2)'), 'the fold to show');
  assert.equal(host.asked.filter(one => one === 'resolutionStatus').length, 1);
  await handle.refresh();
  await handle.refresh();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(host.asked.filter(one => one === 'resolutionStatus').length, 1, 'asked once, not on the screen\'s own refreshes');
});
