// 28h-bugfixes 2b_1 C1: an open of a conversation never waits without limit (A), and the words an agent sends with its error reach the
// person (B). An agent whose handler throws a plain Error is answered by the SDK as 'Internal error' with the real text in data.details.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';
import { reasonOf } from '../dist/open-reason.js';

const BRAINS = ['claude-code|opus', 'claude-code|sonnet', 'cursor|grok'];
const row = (value) => ({
  id: 'principal-brain', name: 'Brain of the principal', category: 'model', type: 'select', currentValue: value,
  options: BRAINS.map(v => ({ value: v, name: v })),
});

/**
 * A plain agent whose handlers can be replaced: the defaults answer at once, on the brain `start`. A replaced handler decides its own answer.
 */
function standIn(handlers = {}, start = 'claude-code|opus') {
  const log = [];
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() {
        return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'fake', version: '1' } };
      },
      async newSession() { log.push('new'); return { sessionId: 's1', configOptions: [row(start)] }; },
      async loadSession({ sessionId }) { log.push(`load ${sessionId}`); return { configOptions: [row(start)] }; },
      async setSessionConfigOption({ value }) { log.push(`brain ${value}`); return { configOptions: [row(value)] }; },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* nothing runs */ },
      ...handlers,
    }), ndJsonStream(output, input));
  };
  return { run, log };
}

/** What a host keeps for one window. */
function windowMemory(value) {
  const memory = { value, load: () => memory.value, save: (next) => { memory.value = next; } };
  return memory;
}

/** The window as it starts: a chat on the window's memory, with its agent. */
function openWindow(memory, a) {
  return chatWith(a.run, new RecordingPort(), { lastConversation: memory });
}

/** Every line the person can read: the chat's entries and what the notifier told the status line. */
const readByPerson = (c) => JSON.stringify(c.chat.snapshot().entries) + ' | ' + c.host.notifier.told.join(' | ');

/** The connect, or 'still waiting' when it has not ended within `ms`. */
async function connectWithin(c, ms = 2000) {
  let guard;
  const result = await Promise.race([
    c.chat.flow.connect().then(() => 'done'),
    new Promise(r => { guard = setTimeout(() => r('still waiting'), ms); }),
  ]);
  clearTimeout(guard);
  return result;
}

test('reasonOf: the text an agent sent in data.details, else an Error\'s message, else the text of a thrown value', () => {
  const sent = Object.assign(new Error('Internal error'), { data: { details: FABLE } });
  assert.equal(reasonOf(sent), FABLE);
  assert.equal(reasonOf(new Error('the agent ended')), 'the agent ended');
  assert.equal(reasonOf('a thrown string'), 'a thrown string');
  assert.equal(reasonOf(Object.assign(new Error('Internal error'), { data: { details: '' } })), 'Internal error', 'an empty details is no reason');
});

const never = () => new Promise(() => {});
const FABLE = 'the model fable is not available for this account';

// A: an agent that never answers. The open gives up within its limit and says so.

test('A1: an agent that never answers its start ends the open within the limit, says it did not answer, and is not left loading', async () => {
  const c = openWindow(windowMemory({ sessionId: 'old' }), standIn({ initialize: never }));
  c.sessions.openLimitMs = 100;
  try {
    assert.equal(await connectWithin(c), 'done');
    assert.match(readByPerson(c), /did not answer/);
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

test('A2: an agent that never answers session/new ends the open within the limit, says it did not answer, and is not left loading', async () => {
  const c = openWindow(windowMemory(), standIn({ newSession: never }));
  c.sessions.openLimitMs = 100;
  try {
    assert.equal(await connectWithin(c), 'done');
    assert.match(readByPerson(c), /did not answer/);
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

test('A3: an agent that never answers session/load of the remembered conversation ends the open within the limit, says it did not answer, and is not left loading', async () => {
  const c = openWindow(windowMemory({ sessionId: 'old' }), standIn({ loadSession: never }));
  c.sessions.openLimitMs = 100;
  try {
    assert.equal(await connectWithin(c), 'done');
    assert.match(readByPerson(c), /did not answer/);
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

// B: an agent whose handler throws a plain Error. The text it sent must reach the person, not 'Internal error'.

test('B1: a reopen the agent refuses with a plain error shows that agent\'s own words in the chat, and is not left loading', async () => {
  const c = openWindow(windowMemory({ sessionId: 'old' }), standIn({
    loadSession: async () => { throw new Error(FABLE); },
  }));
  try {
    assert.equal(await connectWithin(c), 'done');
    assert.match(readByPerson(c), new RegExp(FABLE));
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

test('B2: a new session the agent refuses with a plain error shows that agent\'s own words, and is not left loading', async () => {
  const c = openWindow(windowMemory(), standIn({
    newSession: async () => { throw new Error(FABLE); },
  }));
  try {
    assert.equal(await connectWithin(c), 'done');
    assert.match(readByPerson(c), new RegExp(FABLE));
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

test('B3: the pick of a remembered brain the agent refuses with a plain error shows that agent\'s own words, and is not left loading', async () => {
  const c = openWindow(windowMemory({ sessionId: 'old', agent: 'cursor|grok' }), standIn({
    setSessionConfigOption: async () => { throw new Error(FABLE); },
  }));
  try {
    assert.equal(await connectWithin(c), 'done');
    assert.match(readByPerson(c), new RegExp(FABLE));
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});
