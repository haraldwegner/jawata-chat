// The two switches of the ABC menu, kept per chat window: both on when a chat starts, and a window that opens after they were set off
// starts with both off (his ruling, sprint 28i W8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';

/** An engine that starts a new session with no configuration and answers nothing else. */
function quietEngine() {
  return (input, output) => {
    new AgentSideConnection((conn) => ({
      async initialize() {
        return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'fake', version: '1' } };
      },
      async newSession() { return { sessionId: 's1', configOptions: [] }; },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* nothing runs */ },
    }), ndJsonStream(output, input));
  };
}

/** What a host keeps for the two switches of one window. */
function switchStore(value) {
  const store = { value, saves: [], load: () => store.value, save: (next) => { store.saves.push(next); store.value = next; } };
  return store;
}

const tick = () => new Promise(r => setTimeout(r, 40));

test('a new chat window with nothing kept starts with both switches on', async () => {
  const c = chatWith(quietEngine(),new RecordingPort(), { completionSwitches: switchStore(undefined) });
  try {
    await c.chat.flow.connect();
    await tick();
    assert.deepEqual(c.chat.snapshot().completionSwitches, { list: true, model: true });
  } finally { c.dispose(); }
});

// A chat connected to its agent: the completion requests sent to the engine are read from the host's traffic. Nothing is awaited on an
// answer, since the stand-in agent does not answer the completion method; the request is seen when it is sent.
import { chatOn } from './play.mjs';
import { isViewIntent } from '../dist/index.js';

async function connectedChat() {
  const c = chatOn('R1');
  await c.sessions.connectToAgent('agent');
  c.port.toView.length = 0;
  c.asked = () => c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete').map(t => t.message.params);
  return c;
}
/** The words asks are the requests with a before and no typed; the grey-text asks carry typed. */
const wordAsks = (c) => c.asked().filter(p => p.typed === undefined);
const phraseAsks = (c) => c.asked().filter(p => p.typed !== undefined);
const switchTo = (which, on) => ({ type: 'setCompletionSwitch', which, on });

test('the switch of the words off: no words ask is sent, and the grey-text ask carries useList false and useModel true', async () => {
  const c = await connectedChat();
  try {
    await c.port.deliver(switchTo('list', false));
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.deepEqual(wordAsks(c), []);
    assert.deepEqual(phraseAsks(c).map(p => [p.useList, p.useModel]), [[false, true]]);
  } finally { c.dispose(); }
});

test('the switch of the model off with the list on: the grey-text ask IS sent with useModel false and useList true, and the words ask carries useModel false and useList true', async () => {
  const c = await connectedChat();
  try {
    await c.port.deliver(switchTo('model', false));
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.deepEqual(phraseAsks(c).map(p => [p.useList, p.useModel]), [[true, false]]);
    assert.deepEqual(wordAsks(c).map(p => [p.useList, p.useModel]), [[true, false]]);
  } finally { c.dispose(); }
});

test('both switches off: the chat sends no completion request at all, for either intent', async () => {
  const c = await connectedChat();
  try {
    await c.port.deliver(switchTo('list', false));
    await c.port.deliver(switchTo('model', false));
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.deepEqual(c.asked(), []);
  } finally { c.dispose(); }
});

test('both switches on (the start state): the requests carry useList true and useModel true', async () => {
  const c = await connectedChat();
  try {
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.deepEqual(c.asked().map(p => [p.useList, p.useModel]), [[true, true], [true, true]]);
  } finally { c.dispose(); }
});

test('a call with no flags argument (the comment fields) puts no useList and no useModel in the params', async () => {
  const c = await connectedChat();
  try {
    c.sessions.completeWords(c.sessions.getActiveSessionId(), 'x ').catch(() => {});
    await tick();
    const [params] = c.asked();
    assert.ok(params, 'a request was sent');
    assert.equal('useList' in params, false);
    assert.equal('useModel' in params, false);
  } finally { c.dispose(); }
});

test('setCompletionSwitch is an accepted intent; a malformed one (another switch, a non-boolean on) is refused', () => {
  assert.equal(isViewIntent(switchTo('list', true)), true);
  assert.equal(isViewIntent(switchTo('model', false)), true);
  assert.equal(isViewIntent(switchTo('microphone', true)), false);
  assert.equal(isViewIntent({ type: 'setCompletionSwitch', which: 'list', on: 'yes' }), false);
});

test('a window that opens after both switches were set off through the port starts with both off', async () => {
  const store = switchStore({ list: false, model: false });
  const c = chatWith(quietEngine(),new RecordingPort(), { completionSwitches: store });
  try {
    await c.chat.flow.connect();
    await tick();
    assert.deepEqual(c.chat.snapshot().completionSwitches, { list: false, model: false });
    assert.deepEqual(store.saves, []);
  } finally { c.dispose(); }
});
