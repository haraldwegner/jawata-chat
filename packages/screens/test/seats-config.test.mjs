// The Seats screen: Connect for a brain that is not logged in, the configuration choices of the seats (apply, save), and the deploy after a change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;

const { canConnect, mountScreen } = await import('../dist/index.js');

const seat = (name, extra = {}) => ({ name, command: null, purpose: `${name} does one job. And more.`, when: 'when asked', on: true,
  brain: 'claude-code', model: null, customised: false, acceptsUncontainedWrites: false, editsFiles: false, ...extra });
const brain = (id, extra = {}) => ({ id, label: id.toUpperCase(), installed: true, login: 'loggedIn', reason: null, loginCommand: `${id} login`,
  models: null, hirable: true, takesModel: true, writesHeldByInstruction: false, ...extra });
const chat = (id, extra = {}) => ({ id, label: id.toUpperCase(), ready: true, install: null, ...extra });
const seats = [seat('architect', { command: 'refactor' }), seat('cataloguer')];

/** A host that records what the screen asked, with a configuration list of two names and the current one quick. */
function fakeHost({ connectError = '', saveError = '' } = {}) {
  const asked = [];
  return {
    asked,
    theme: () => 'light',
    seatsView: async () => ({ seats: seats.map(one => ({ ...one })), errors: [], refusals: [], configurations: ['quick', 'careful'], current: 'quick', changed: false }),
    brainsStatus: async () => [brain('claude-code', { login: 'notLoggedIn', reason: 'not logged in' }), brain('codex')],
    conversationBrains: async () => [chat('claude-code'), chat('codex', { ready: false, install: 'npm install -g @zed-industries/codex-acp' })],
    conversationModels: async () => ['Opus', 'Sonnet'],
    brainProbe: async () => ({ brain: 'claude-code', ok: true, answer: 'OK', modelsUsed: [], costUsd: null, seconds: 1, error: null, loginCommand: 'claude-code login' }),
    brainConnect: async id => {
      asked.push(`brainConnect:${id}`);
      if (connectError) { throw new Error(connectError); }
      return null;
    },
    seatConfigApply: async name => { asked.push(`seatConfigApply:${name}`); return { seats: seats.map(one => ({ ...one })), errors: [], refusals: [], configurations: ['quick', 'careful'], current: name, changed: true }; },
    seatConfigSave: async name => {
      asked.push(`seatConfigSave:${name}`);
      if (saveError) { throw new Error(saveError); }
      return { seats: seats.map(one => ({ ...one })), errors: [], refusals: [], configurations: ['quick', 'careful', name], current: name, changed: false };
    },
    seatChange: async (name, change) => {
      asked.push(`change:${name}:${JSON.stringify(change)}`);
      return { seats: seats.map(one => ({ ...one })), errors: [], refusals: [], configurations: ['quick', 'careful'], current: 'quick', changed: true };
    },
    deploySeats: async () => { asked.push('deploySeats'); return null; },
  };
}

async function until(condition, what) {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** Sets a controlled input's value the way a person's typing does, so the screen's state sees it. */
function typeInto(element, value) {
  const proto = element instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
  element.dispatchEvent(new window.Event(element instanceof window.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

const buttonNamed = (root, text) => [...root.querySelectorAll('button')].find(button => button.textContent.trim() === text);

test('when a brain is installed and not logged in, the row of a seat shows Connect and pressing it asks brainConnect once with that brain', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = fakeHost();
  mountScreen(root, host, 'seats');
  await until(() => buttonNamed(root, 'Connect CLAUDE-CODE'), 'the Connect button');
  buttonNamed(root, 'Connect CLAUDE-CODE').click();
  await until(() => host.asked.includes('brainConnect:claude-code'), 'brainConnect to be asked');
  assert.equal(host.asked.filter(call => call === 'brainConnect:claude-code').length, 1, host.asked.join());
  root.remove();
});

test('a brainConnect that fails says the label and the error on the page', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  mountScreen(root, fakeHost({ connectError: 'login refused' }), 'seats');
  await until(() => buttonNamed(root, 'Connect CLAUDE-CODE'), 'the Connect button');
  buttonNamed(root, 'Connect CLAUDE-CODE').click();
  await until(() => root.textContent.includes('CLAUDE-CODE: login refused'), 'the failure to be said');
  root.remove();
});

test('choosing careful in the Configuration select asks seatConfigApply once with careful, then deploySeats once, and says The next hire uses “careful”.', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = fakeHost();
  mountScreen(root, host, 'seats');
  await until(() => root.querySelector('select.seat-config'), 'the Configuration select');
  typeInto(root.querySelector('select.seat-config'), 'careful');
  await until(() => host.asked.includes('deploySeats'), 'deploySeats to be asked');
  assert.equal(host.asked.filter(call => call === 'seatConfigApply:careful').length, 1, host.asked.join());
  assert.equal(host.asked.filter(call => call === 'deploySeats').length, 1, host.asked.join());
  await until(() => root.textContent.includes('The next hire uses “careful”.'), 'the sentence to be said');
  root.remove();
});

test('Save as…, a typed name third and Save asks seatConfigSave once with third and says Saved “third”.', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = fakeHost();
  mountScreen(root, host, 'seats');
  await until(() => buttonNamed(root, 'Save as…'), 'the Save as button');
  buttonNamed(root, 'Save as…').click();
  await until(() => root.querySelector('input.seat-config-name'), 'the name field');
  typeInto(root.querySelector('input.seat-config-name'), 'third');
  buttonNamed(root, 'Save').click();
  await until(() => host.asked.includes('seatConfigSave:third'), 'seatConfigSave to be asked');
  assert.equal(host.asked.filter(call => call === 'seatConfigSave:third').length, 1, host.asked.join());
  await until(() => root.textContent.includes('Saved “third”.'), 'the sentence to be said');
  root.remove();
});

test('Save with an empty name asks nothing and says Give it a name first.', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = fakeHost();
  mountScreen(root, host, 'seats');
  await until(() => buttonNamed(root, 'Save as…'), 'the Save as button');
  buttonNamed(root, 'Save as…').click();
  await until(() => root.querySelector('input.seat-config-name'), 'the name field');
  buttonNamed(root, 'Save').click();
  await until(() => root.textContent.includes('Give it a name first.'), 'the sentence to be said');
  assert.equal(host.asked.filter(call => call.startsWith('seatConfigSave')).length, 0, host.asked.join());
  root.remove();
});

test('canConnect answers true for an installed brain that is not logged in, and false for a logged-in one, a brain not installed, and an unknown login state', () => {
  assert.equal(canConnect(brain('claude-code', { installed: true, login: 'notLoggedIn' })), true);
  assert.equal(canConnect(brain('claude-code', { installed: true, login: 'loggedIn' })), false);
  assert.equal(canConnect(brain('claude-code', { installed: false, login: 'notLoggedIn' })), false);
  assert.equal(canConnect(brain('claude-code', { installed: true, login: 'unknown' })), false);
});

test('a successful seatChange through the Enabled switch is followed by one deploySeats', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = fakeHost();
  mountScreen(root, host, 'seats');
  await until(() => root.querySelector('.seat-line input[type=checkbox]'), 'the Enabled switch');
  root.querySelector('.seat-line input[type=checkbox]').click();
  await until(() => host.asked.includes('deploySeats'), 'deploySeats to be asked');
  assert.equal(host.asked.filter(call => call === 'deploySeats').length, 1, host.asked.join());
  root.remove();
});
