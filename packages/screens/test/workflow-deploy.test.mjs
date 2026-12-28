// The Workflow screen asks the host to deploy the seats after every change it makes, on a fake host.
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

const row = (name, parent, role, placed = false) => ({ name, command: null, parent, role, escalatesTo: null, placed, helper: null });
const tree = [row('main', null, 'principal'), row('pm', 'main', 'worker'), row('developer', 'pm', 'worker')];
/** The tree after the developer's role was changed and held: the developer is placed as a reviewer. */
const changed = [row('main', null, 'principal'), row('pm', 'main', 'worker'), row('developer', 'pm', 'reviewer', true)];

/**
 * A host that answers the chart and records the calls the screen makes, in order: `seatChange` and `deploySeats`.
 * `refuse` makes seatChange throw; `deployFails` makes deploySeats throw; `answer` is what seatChange answers.
 */
function workflowHost({ refuse = '', deployFails = '', answer = changed, start = tree } = {}) {
  const asked = [];
  const changes = [];
  const host = {
    asked,
    changes,
    theme: () => 'light',
    workflowView: async () => ({ rows: start, errors: [], refusals: [] }),
    seatChange: async (name, change) => {
      asked.push('seatChange');
      changes.push({ name, change });
      if (refuse) { throw new Error(refuse); }
      return { rows: answer, errors: [], refusals: [] };
    },
    deploySeats: async () => {
      asked.push('deploySeats');
      if (deployFails) { throw new Error(deployFails); }
      return null;
    },
  };
  return host;
}

/** Waits until the condition holds; a render and a promise take their own time on a busy machine. */
async function until(condition, what) {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** Mounts the chart and unlocks it, so a role can be changed. */
async function unlockedChart(host) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, host, 'workflow');
  await until(() => root.querySelector('.wf-box'), 'the chart');
  [...root.querySelectorAll('button')].find(button => button.textContent === 'Locked').click();
  await until(() => [...root.querySelectorAll('button')].some(button => button.textContent === 'Unlocked'), 'the unlock');
  return root;
}

/** The developer's role button, which changes its role when clicked. */
const developerRole = (root) => [...root.querySelectorAll('.wf-box')].find(box => box.textContent.startsWith('developer')).querySelector('.wf-role');

test('a successful change from the Workflow asks seatChange and then deploySeats exactly once, in that order', async () => {
  const host = workflowHost();
  const root = await unlockedChart(host);
  developerRole(root).click();
  await until(() => host.asked.includes('deploySeats'), 'the deploy to be asked');
  assert.deepEqual(host.asked, ['seatChange', 'deploySeats']);
  assert.equal(host.changes[0].name, 'developer');
});

test('a seatChange the host refuses asks no deploySeats and says the host\'s reason on the page', async () => {
  const host = workflowHost({ refuse: 'the engine would refuse this tree: a worker cannot hire' });
  const root = await unlockedChart(host);
  developerRole(root).click();
  await until(() => root.textContent.includes('the engine would refuse this tree'), 'the refusal');
  assert.deepEqual(host.asked, ['seatChange']);
});

test('a deploySeats that fails says its error on the page and leaves the chart as the host answered it', async () => {
  const host = workflowHost({ deployFails: 'disk full' });
  const root = await unlockedChart(host);
  developerRole(root).click();
  await until(() => root.textContent.includes('disk full'), 'the deploy error');
  assert.deepEqual(host.asked, ['seatChange', 'deploySeats']);
  assert.equal(developerRole(root).textContent, 'reviewer', 'the change the host answered stays on the chart');
});

test('Back to default asks deploySeats after each seatChange it makes, and nothing else', async () => {
  const host = workflowHost({ start: changed, answer: changed });
  const root = await unlockedChart(host);
  [...root.querySelectorAll('button')].find(button => button.textContent === 'Back to default').click();
  await until(() => host.asked.length >= 2, 'the back-to-default changes to be asked');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(host.asked, ['seatChange', 'deploySeats'], 'one placed seat, one change, one deploy');
  assert.deepEqual(host.changes[0].change, { setting: 'workflowDefault' });
});
