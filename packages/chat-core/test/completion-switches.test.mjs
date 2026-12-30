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
/** The flags requests the chat has sent (`_jawata/complete/flags`), read from the host's traffic. */
const flagsSent = (c) => c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete/flags').map(t => t.message.params);
/** The flag fields a request carries: the completion requests carry none; the flags request carries both. */
const flagFields = (p) => ['useList', 'useModel'].filter(k => k in p);

test('the switch of the words off: no words ask is sent, and the grey-text ask is sent; the flags request carries useList false and useModel true', async () => {
  const c = await connectedChat();
  try {
    await c.port.deliver(switchTo('list', false));
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.deepEqual(wordAsks(c), []);
    assert.equal(phraseAsks(c).length, 1);
    for (const p of c.asked()) { assert.deepEqual(flagFields(p), [], 'an ask carries a flag field'); }
    assert.deepEqual(flagsSent(c).at(-1), { useList: false, useModel: true });
  } finally { c.dispose(); }
});

test('the switch of the model off with the list on: the grey-text ask and the words ask are both sent; the flags request carries useList true and useModel false', async () => {
  const c = await connectedChat();
  try {
    await c.port.deliver(switchTo('model', false));
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.equal(phraseAsks(c).length, 1);
    assert.equal(wordAsks(c).length, 1);
    for (const p of c.asked()) { assert.deepEqual(flagFields(p), [], 'an ask carries a flag field'); }
    assert.deepEqual(flagsSent(c).at(-1), { useList: true, useModel: false });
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

test('both switches on (the start state): two asks are sent; the flags request carries useList true and useModel true', async () => {
  const c = await connectedChat();
  try {
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.equal(c.asked().length, 2);
    for (const p of c.asked()) { assert.deepEqual(flagFields(p), [], 'an ask carries a flag field'); }
    assert.deepEqual(flagsSent(c).at(-1), { useList: true, useModel: true });
  } finally { c.dispose(); }
});

test('no completion request carries useList or useModel: with both on, both off, or the list on and the model off, every ask sent has neither key', async () => {
  const states = [
    { name: 'both on', set: [] },
    { name: 'both off', set: [switchTo('list', false), switchTo('model', false)] },
    { name: 'list on, model off', set: [switchTo('model', false)] },
  ];
  for (const s of states) {
    const c = await connectedChat();
    try {
      for (const m of s.set) { await c.port.deliver(m); }
      c.port.deliver({ type: 'completeWords', before: 'x ' });
      c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
      await tick();
      for (const p of c.asked()) {
        assert.deepEqual(flagFields(p), [], `${s.name}: an ask carries a flag field`);
      }
    } finally { c.dispose(); }
  }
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
