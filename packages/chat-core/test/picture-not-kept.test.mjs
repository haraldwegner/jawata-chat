// A picture the chat sent is counted per user message, and a loaded session whose replay lost one says so on the cursor brain only.
// The agent is a small fake over the SDK: it answers a prompt at once, and when loaded it replays what it is given and names its brain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

const SENT = 'Cursor does not keep pictures; this one was not kept';
const tick = () => new Promise(r => setTimeout(r, 30));

/** A store of the counts by session, which the test can read back. */
function memoryPictures(held = {}) {
  const kept = new Map(Object.entries(held));
  const saves = [];
  return {
    saves,
    load: (sessionId) => [...(kept.get(sessionId) ?? [])],
    save: (sessionId, perMessage) => { saves.push([sessionId, [...perMessage]]); kept.set(sessionId, [...perMessage]); },
  };
}

const brainOption = (value) => ({ id: 'principal-brain', name: 'Brain', type: 'select', category: 'model', currentValue: value, options: [{ value, name: value }] });
const text = (words) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: words } });
const picture = () => ({ sessionUpdate: 'user_message_chunk', content: { type: 'image', mimeType: 'image/png', data: 'AAA' } });

/** An agent that answers a prompt at once; when a session is loaded it replays `replay` and names `brain` as the principal's brain. */
function agentRunner({ brain = 'cursor', replay = [] } = {}) {
  return (input, output) => {
    new AgentSideConnection((conn) => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'replaying', version: '1' } }; },
      async newSession() { return { sessionId: 's-new' }; },
      async loadSession({ sessionId }) {
        for (const update of replay) { await conn.sessionUpdate({ sessionId, update }); }
        return { configOptions: [brainOption(brain)] };
      },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* nothing to end */ },
    }), ndJsonStream(output, input));
  };
}

/** A chat connected to the agent and its session loaded from `sessionId`; the page's user messages are returned as the chat holds them. */
async function loaded(run, sessionId, ports) {
  const c = chatWith(run, undefined, ports);
  await c.sessions.connectToAgent('agent');
  await c.sessions.loadSession('agent', sessionId);
  await tick();
  return { c, users: () => c.chat.snapshot().entries.filter(e => e.kind === 'user').map(e => e.text) };
}

test('a prompt sent with two pictures saves [0, 2] for a session that already held one user message', async () => {
  const pictures = memoryPictures();
  const c = chatWith(agentRunner(), undefined, { sentPictures: pictures });
  try {
    await c.sessions.connectToAgent('agent');
    await c.chat.sendPrompt('first');
    await c.port.deliver({ type: 'attachPasted', name: 'a.png', mimeType: 'image/png', data: 'AAA' });
    await c.port.deliver({ type: 'attachPasted', name: 'b.png', mimeType: 'image/png', data: 'BBB' });
    const attached = c.port.toView.filter(m => m.type === 'file-attached');
    await c.port.deliver({ type: 'sendPrompt', text: 'look', files: attached.map(m => m.path) });
    await tick();
    assert.deepEqual(pictures.saves, [['s-new', [0, 2]]]);
  } finally { c.dispose(); }
});

test('a prompt sent with no picture saves nothing for pictures', async () => {
  const pictures = memoryPictures();
  const c = chatWith(agentRunner(), undefined, { sentPictures: pictures });
  try {
    await c.sessions.connectToAgent('agent');
    await c.chat.sendPrompt('first');
    await tick();
    assert.deepEqual(pictures.saves, []);
  } finally { c.dispose(); }
});

test('a loaded cursor session whose second user message shows no picture, where the store says it carried one, gets the sentence on that message, exactly once', async () => {
  const replay = [text('first'), { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }, text('second')];
  const { c, users } = await loaded(agentRunner({ brain: 'cursor', replay }), 'old', { sentPictures: memoryPictures({ old: [0, 1] }) });
  try {
    assert.deepEqual(users(), ['first', `second\n${SENT}`]);
    assert.equal(users().join('\n').split(SENT).length - 1, 1, 'the sentence is said once');
  } finally { c.dispose(); }
});

test('the same replay on a claude brain adds no sentence', async () => {
  const replay = [text('first'), { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }, text('second')];
  const { c, users } = await loaded(agentRunner({ brain: 'claude', replay }), 'old', { sentPictures: memoryPictures({ old: [0, 1] }) });
  try {
    assert.deepEqual(users(), ['first', 'second']);
  } finally { c.dispose(); }
});

test('a replay that carries the picture back adds no sentence', async () => {
  const replay = [text('first'), { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }, text('second'), picture()];
  const { c, users } = await loaded(agentRunner({ brain: 'cursor', replay }), 'old', { sentPictures: memoryPictures({ old: [0, 1] }) });
  try {
    assert.deepEqual(users(), ['first', 'second']);
  } finally { c.dispose(); }
});

test('a loaded session the store knows nothing about adds no sentence, even on the cursor brain', async () => {
  const replay = [text('first'), { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }, text('second')];
  const { c, users } = await loaded(agentRunner({ brain: 'cursor', replay }), 'unknown', { sentPictures: memoryPictures({ old: [0, 1] }) });
  try {
    assert.deepEqual(users(), ['first', 'second']);
  } finally { c.dispose(); }
});

test('with no sentPictures port the chat sends and loads as before and says nothing', async () => {
  const replay = [text('first'), { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }, text('second')];
  const { c, users } = await loaded(agentRunner({ brain: 'cursor', replay }), 'old', {});
  try {
    assert.deepEqual(users(), ['first', 'second']);
  } finally { c.dispose(); }
});
