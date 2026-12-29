// The engine is told the two completion switches (_jawata/complete/flags): once when a conversation opens with the kept values, once at
// each flip of either switch, and the completion asks keep the rules of the switches they already had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replayAgent, readSession } from '@jawata/acp-contract';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';
import { sessionFile } from './play.mjs';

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
const switchTo = (which, on) => ({ type: 'setCompletionSwitch', which, on });

/** The flags requests the chat has sent, read from the host's traffic. */
const flagsSent = (c) => c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete/flags').map(t => t.message.params);
/** The completion asks the chat has sent (the requests of `_jawata/complete` only; the flags request is not one of them). */
const completionSent = (c) => c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete').map(t => t.message.params);

/** A chat on a new conversation of the quiet engine, with the given kept switches, connected. */
async function openedChat(kept) {
  const c = chatWith(quietEngine(), new RecordingPort(), { completionSwitches: switchStore(kept) });
  await c.chat.flow.connect();
  await tick();
  return c;
}

/** A chat on the replayed R1 conversation, with the given kept switches, connected (the conversation is loaded). */
async function reopenedChat(kept) {
  const session = readSession(sessionFile('R1'));
  const c = chatWith((input, output) => replayAgent(session, output, input), new RecordingPort(), { completionSwitches: switchStore(kept) });
  await c.sessions.connectToAgent('agent');
  await tick();
  return c;
}

test('(1) a chat that opens a conversation with the kept switches list on and model off sends one flags request with useList true and useModel false', async () => {
  const c = await openedChat({ list: true, model: false });
  try {
    assert.deepEqual(flagsSent(c), [{ useList: true, useModel: false }]);
  } finally { c.dispose(); }
});

test('(2) each flip of a switch sends the flags with both values then held, and a switch set to the value it already has sends none', async () => {
  const c = await openedChat({ list: true, model: false });
  try {
    await c.port.deliver(switchTo('list', false));
    await c.port.deliver(switchTo('model', true));
    await c.port.deliver(switchTo('model', true));
    await tick();
    assert.deepEqual(flagsSent(c), [
      { useList: true, useModel: false },
      { useList: false, useModel: false },
      { useList: false, useModel: true },
    ]);
  } finally { c.dispose(); }
});

test('(3) with both switches off no completion ask is sent, while the flags request has been sent', async () => {
  const c = await openedChat({ list: false, model: false });
  try {
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    await tick();
    assert.deepEqual(completionSent(c), []);
    assert.deepEqual(flagsSent(c), [{ useList: false, useModel: false }]);
  } finally { c.dispose(); }
});

test('(4) a loaded conversation sends the flags request once, after its load ended', async () => {
  const c = await reopenedChat({ list: true, model: true });
  try {
    assert.equal(flagsSent(c).length, 1);
    assert.deepEqual(flagsSent(c), [{ useList: true, useModel: true }]);
  } finally { c.dispose(); }
});

test('(5) when the engine rejects the flags request the chat logs the error and keeps working: a later words ask still goes out', async () => {
  const c = await openedChat({ list: true, model: true });
  try {
    c.sessions.sendCompleteFlags = async () => { throw new Error('engine refused'); };
    await c.port.deliver(switchTo('list', false));
    await tick();
    assert.match(JSON.stringify(c.host.logged), /Failed to send the completion flags/);
    await c.port.deliver(switchTo('list', true));
    c.port.deliver({ type: 'completeWords', before: 'x ' });
    await tick();
    assert.equal(completionSent(c).length, 1);
  } finally { c.dispose(); }
});
