// A prompt that waits behind the running turn can be taken out before it is sent (28i R1.1 D25, ledger row 28i-UX-6; his words after
// two buttons of the Jawata Project Manager had sent their prompts while a turn ran: "If a prompt is in the queue I cannot cancel it.",
// "There should be a cross for cancellin"). Each waiting prompt has a number; the page asks with `dropQueued` and that number, the
// core takes that one out, says `promptDropped`, and the agent never gets it. The agent is the slow fake of queue.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

/** An agent whose `session/prompt` does not answer until released. */
function slowAgent() {
  const log = [];
  const waiting = [];
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'slow', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ prompt }) {
        log.push(['prompt', prompt.map(b => b.type === 'text' ? b.text : `${b.type}:${b.name}:${b.uri}`)]);
        return new Promise(resolve => { waiting.push(resolve); });
      },
      async cancel() { log.push(['cancel']); waiting.shift()?.({ stopReason: 'cancelled' }); },
    }), ndJsonStream(output, input));
  };
  return { run, log, release: () => waiting.shift()?.({ stopReason: 'end_turn' }) };
}

const tick = () => new Promise(r => setTimeout(r, 30));
const sentTexts = (log) => log.filter(e => e[0] === 'prompt').map(e => e[1][0]);
const waitingTexts = (c) => c.chat.snapshot().queued.map(q => q.text);

/** A chat with a turn running on "one" and three prompts waiting behind it: one typed, one a host's button sent, one typed. */
async function threeWaiting() {
  const agent = slowAgent();
  const c = chatWith(agent.run);
  await c.sessions.connectToAgent('agent');
  c.port.toView.length = 0;
  const first = c.chat.sendPrompt('one');
  await tick();
  await c.port.deliver({ type: 'sendPrompt', text: 'typed first' });
  await c.chat.sendPrompt('sent by a button of the Project Manager');
  await c.port.deliver({ type: 'sendPrompt', text: 'typed last' });
  return { agent, c, first };
}

/** Lets the running turn and every waiting one end, and returns what the agent was sent. */
async function untilAllSent({ agent, first }) {
  for (let i = 0; i < 6; i++) { agent.release(); await tick(); }
  await first;
  return sentTexts(agent.log);
}

test('with a turn running, a typed prompt and a prompt a host\'s button sent each wait under a number of their own, which the page is told', async () => {
  const t = await threeWaiting();
  try {
    assert.deepEqual(waitingTexts(t.c), ['typed first', 'sent by a button of the Project Manager', 'typed last']);
    const ids = t.c.chat.snapshot().queued.map(q => q.id);
    assert.ok(ids.every(id => typeof id === 'number'), `each waiting prompt has a number: ${JSON.stringify(ids)}`);
    assert.equal(new Set(ids).size, 3, `the numbers differ: ${JSON.stringify(ids)}`);
    assert.deepEqual(t.c.port.toView.filter(m => m.type === 'promptQueued').map(m => m.id), ids, 'the page is told each number as the prompt begins to wait');
    await untilAllSent(t);
  } finally { t.c.dispose(); }
});

test('taking out the middle one removes that one and leaves the others in their order, and the agent never gets it', async () => {
  const t = await threeWaiting();
  try {
    const middle = t.c.chat.snapshot().queued[1];
    await t.c.port.deliver({ type: 'dropQueued', id: middle.id });
    assert.deepEqual(waitingTexts(t.c), ['typed first', 'typed last'], 'the page shows the two that are left');
    assert.deepEqual(t.c.port.toView.filter(m => m.type === 'promptDropped'), [{ type: 'promptDropped', id: middle.id }], 'the page is told which one is gone');
    assert.deepEqual(sentTexts(t.agent.log), ['one'], 'nothing is sent while the turn runs');
    assert.deepEqual(await untilAllSent(t), ['one', 'typed first', 'typed last'], 'the one taken out never reaches the agent');
    assert.equal(t.c.chat.snapshot().queued.length, 0);
    assert.equal(t.agent.log.filter(e => e[0] === 'cancel').length, 0, 'the running turn was not cancelled');
  } finally { t.c.dispose(); }
});

test('taking out the first and the last works the same: each cross takes out its own prompt', async () => {
  const t = await threeWaiting();
  try {
    const [head, , tail] = t.c.chat.snapshot().queued;
    await t.c.port.deliver({ type: 'dropQueued', id: tail.id });
    await t.c.port.deliver({ type: 'dropQueued', id: head.id });
    assert.deepEqual(waitingTexts(t.c), ['sent by a button of the Project Manager']);
    assert.deepEqual(await untilAllSent(t), ['one', 'sent by a button of the Project Manager']);
  } finally { t.c.dispose(); }
});

test('a number that names no waiting prompt changes nothing: one that never waited, and one taken out before', async () => {
  const t = await threeWaiting();
  try {
    const middle = t.c.chat.snapshot().queued[1];
    await t.c.port.deliver({ type: 'dropQueued', id: 987654 });
    assert.deepEqual(waitingTexts(t.c), ['typed first', 'sent by a button of the Project Manager', 'typed last']);
    await t.c.port.deliver({ type: 'dropQueued', id: middle.id });
    await t.c.port.deliver({ type: 'dropQueued', id: middle.id });
    assert.equal(t.c.port.toView.filter(m => m.type === 'promptDropped').length, 1, 'the page is told once');
    assert.deepEqual(await untilAllSent(t), ['one', 'typed first', 'typed last']);
  } finally { t.c.dispose(); }
});

test('the prompt that is being sent is no longer waiting: a cross clicked too late takes nothing out, and the prompt behind it is still sent', async () => {
  const t = await threeWaiting();
  try {
    const head = t.c.chat.snapshot().queued[0];
    t.agent.release(); // the turn on "one" ends, and "typed first" is sent
    await tick();
    assert.deepEqual(sentTexts(t.agent.log), ['one', 'typed first']);
    await t.c.port.deliver({ type: 'dropQueued', id: head.id });
    assert.deepEqual(t.c.port.toView.filter(m => m.type === 'promptDropped'), [], 'nothing was taken out');
    assert.deepEqual(waitingTexts(t.c), ['sent by a button of the Project Manager', 'typed last']);
    assert.deepEqual(await untilAllSent(t), ['one', 'typed first', 'sent by a button of the Project Manager', 'typed last'], 'no prompt behind it was lost');
  } finally { t.c.dispose(); }
});
