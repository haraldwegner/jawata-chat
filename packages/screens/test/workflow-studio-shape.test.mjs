// The Workflow screen fed the studio's own row shape: no helper key, a noPlaceReason instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;

const { failureTargets, mountScreen } = await import('../dist/index.js');

const row = (name, extra = {}) => ({ name, command: null, escalatesTo: null, noFile: false, noPlaceReason: null, parent: null,
  placed: false, role: 'worker', signed: true, ...extra });

const studioRows = [
  row('main', { role: 'lead' }),
  row('pm', { parent: 'main', role: 'lead' }),
  row('developer', { parent: 'pm' }),
  row('architect', { parent: 'main', command: 'refactor' }),
  row('report', { command: 'report', noPlaceReason: 'the signed tree does not know it' }),
];

async function until(condition, what) {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const hostWith = rows => ({ theme: () => 'light', workflowView: async () => ({ rows, errors: [], refusals: [] }), deploySeats: async () => null });

test('a studio row without a helper key is drawn as a seat of the tree, and a row with a noPlaceReason is not', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, hostWith(studioRows), 'workflow');
  await until(() => root.querySelector('.wf-box'), 'the chart');
  const boxes = [...root.querySelectorAll('.wf-box')].map(box => box.querySelector('.wf-name').textContent);
  assert.ok(boxes.includes('pm'), boxes.join(' | '));
  assert.ok(boxes.includes('developer'), boxes.join(' | '));
  assert.ok(boxes.includes('architect'), boxes.join(' | '));
  assert.ok(!boxes.includes('report'), boxes.join(' | '));
  root.remove();
});

test('the page lists the one helper with its command, titled with its noPlaceReason', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, hostWith(studioRows), 'workflow');
  await until(() => root.querySelector('.wf-box'), 'the chart');
  const helpers = [...root.querySelectorAll('.wf-helper')];
  assert.equal(helpers.length, 1, helpers.map(helper => helper.textContent).join(' | '));
  assert.match(helpers[0].textContent, /\/report/);
  assert.equal(helpers[0].title, 'the signed tree does not know it');
  root.remove();
});

test('a studio-shaped seat is not listed as a helper', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, hostWith(studioRows), 'workflow');
  await until(() => root.querySelector('.wf-box'), 'the chart');
  const texts = [...root.querySelectorAll('.wf-helper')].map(helper => helper.textContent);
  assert.ok(!texts.some(text => /\b(pm|developer)\b/.test(text)), texts.join(' | '));
  root.remove();
});

test('failure targets of the developer are the other seats of the tree, sorted, never the helper', () => {
  const developer = studioRows.find(one => one.name === 'developer');
  assert.deepEqual(failureTargets(developer, studioRows), ['architect', 'main', 'pm']);
});

test('a helper key decides when present: an empty string is a helper that starts on its own, a null is a seat even with a noPlaceReason', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const rows = [
    row('main', { role: 'lead' }),
    row('review', { command: 'review', helper: '' }),
    row('tracker', { parent: 'main', helper: null, noPlaceReason: 'a reason that the key overrides' }),
  ];
  mountScreen(root, hostWith(rows), 'workflow');
  await until(() => root.querySelector('.wf-box'), 'the chart');
  const review = [...root.querySelectorAll('.wf-helper')].find(helper => helper.textContent.includes('/review'));
  assert.ok(review, 'review is listed as a helper');
  assert.equal(review.title, 'Not hired: it starts on its own.');
  const boxes = [...root.querySelectorAll('.wf-box')].map(box => box.querySelector('.wf-name').textContent);
  assert.ok(boxes.includes('tracker'), boxes.join(' | '));
  root.remove();
});

async function unlockedBoxOf(name, rows) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, hostWith(rows), 'workflow');
  await until(() => root.querySelector('.wf-box'), 'the chart');
  const lock = [...root.querySelectorAll('button')].find(button => button.textContent === 'Locked');
  assert.ok(lock, 'the Locked button is shown');
  lock.click();
  await until(() => root.querySelector('.wf-org-unlocked'), 'the unlocked chart');
  const box = [...root.querySelectorAll('.wf-box')].find(one => one.querySelector('.wf-name').textContent === name);
  assert.ok(box, `the seat ${name} is drawn`);
  return { box, root };
}

test('an unlocked chart: a seat with noFile is not draggable', async () => {
  const rows = [row('main', { role: 'lead' }), row('pm', { parent: 'main', role: 'lead', noFile: true })];
  const { box, root } = await unlockedBoxOf('pm', rows);
  assert.equal(box.getAttribute('draggable'), 'false');
  root.remove();
});

test('an unlocked chart: the role button of a seat with noFile is disabled', async () => {
  const rows = [row('main', { role: 'lead' }), row('pm', { parent: 'main', role: 'lead', noFile: true })];
  const { box, root } = await unlockedBoxOf('pm', rows);
  assert.equal(box.querySelector('.wf-role').disabled, true);
  root.remove();
});

test('an unlocked chart: a seat without noFile is draggable and its role button is enabled', async () => {
  const rows = [row('main', { role: 'lead' }), row('pm', { parent: 'main', role: 'lead', noFile: false })];
  const { box, root } = await unlockedBoxOf('pm', rows);
  assert.equal(box.getAttribute('draggable'), 'true');
  assert.equal(box.querySelector('.wf-role').disabled, false);
  root.remove();
});
