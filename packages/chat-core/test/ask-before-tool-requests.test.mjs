// A tool request without a diff is put to the person in the chat, whatever the host offers: the chat decides nothing from a setting (FX-C4).
// The agent is a small fake over the SDK that asks while a prompt runs and keeps what it was answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

const options = [
  { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
  { optionId: 'allow-always', name: 'Yes, always', kind: 'allow_always' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];
const noAllowOnce = [
  { optionId: 'allow-always', name: 'Yes, always', kind: 'allow_always' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];

/** An agent that, in each prompt, asks for a command with no diff and keeps the answer; the prompt ends when the answer is in. */
function askingAgent(offered) {
  const answers = [];
  const run = (input, output) => {
    new AgentSideConnection((conn) => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'asking', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ sessionId }) {
        answers.push(await conn.requestPermission({ sessionId, toolCall: { toolCallId: 't', title: 'Run a command' }, options: offered }));
        return { stopReason: 'end_turn' };
      },
      async cancel() { /* the answer to the question is what ends the prompt */ },
    }), ndJsonStream(output, input));
  };
  return { run, answers };
}

const tick = () => new Promise(r => setTimeout(r, 30));
const ofType = (c, type) => c.port.toView.filter(m => m.type === type);

/** A chat whose agent asks for a command with no diff. */
async function asking(offered) {
  const agent = askingAgent(offered);
  const c = chatWith(agent.run);
  await c.sessions.connectToAgent('agent');
  const turn = c.chat.sendPrompt('go');
  await tick();
  return { agent, c, turn };
}

test('a request without a diff is posted with no diffs and the agent waits until the page answers: Accept gives the allow_once choice, Reject the reject_once choice', async () => {
  for (const [choice, optionId] of [['accept', 'allow-once'], ['reject', 'reject']]) {
    const { agent, c, turn } = await asking(options);
    try {
      const [request] = ofType(c, 'permissionRequest');
      assert.ok(request, `${choice}: the request is posted to the page`);
      assert.equal(request.title, 'Run a command');
      assert.deepEqual(request.diffs, []);
      assert.deepEqual(agent.answers, [], `${choice}: nothing is answered before the person does`);
      await c.port.deliver({ type: 'answerPermission', requestId: request.requestId, optionId });
      await turn;
      assert.deepEqual(agent.answers, [{ outcome: { outcome: 'selected', optionId } }], choice);
    } finally { c.dispose(); }
  }
});

test('for an agent that offers allow_always, allow_once and reject_once, the posted options hold only the allow_once and reject_once ids, and an answer naming allow_always is ignored and logged', async () => {
  const { agent, c, turn } = await asking(options);
  try {
    const [request] = ofType(c, 'permissionRequest');
    assert.deepEqual(request.options.map(o => o.optionId), ['allow-once', 'reject']);
    await c.port.deliver({ type: 'answerPermission', requestId: request.requestId, optionId: 'allow-always' });
    await tick();
    assert.deepEqual(agent.answers, [], 'the agent is not answered with allow_always');
    assert.equal(c.host.logged.filter(l => /names nothing that waits/.test(l)).length, 1);
    await c.port.deliver({ type: 'answerPermission', requestId: request.requestId, optionId: 'reject' });
    await turn;
  } finally { c.dispose(); }
});

test('with no allow_once option offered, a request without a diff is answered cancelled and the page is told nothing', async () => {
  const { agent, c, turn } = await asking(noAllowOnce);
  try {
    await turn;
    assert.deepEqual(agent.answers, [{ outcome: { outcome: 'cancelled' } }]);
    assert.deepEqual(ofType(c, 'permissionRequest'), []);
  } finally { c.dispose(); }
});

test('cancelling the turn answers a waiting request without a diff as cancelled and takes the card off the page', async () => {
  const { agent, c, turn } = await asking(options);
  try {
    await c.port.deliver({ type: 'cancelTurn' });
    await turn;
    assert.deepEqual(agent.answers, [{ outcome: { outcome: 'cancelled' } }]);
    assert.deepEqual(c.chat.snapshot().proposals, []);
    assert.equal(ofType(c, 'permissionResolved').length, 1);
  } finally { c.dispose(); }
});

test('the chat decides nothing from a setting a host may still carry: a host that offers toolRequests as allow still gets a request without a diff put to the person', async () => {
  const agent = askingAgent(options);
  const c = chatWith(agent.run);
  c.host.settings.toolRequests = () => 'allow';
  await c.sessions.connectToAgent('agent');
  const turn = c.chat.sendPrompt('go');
  await tick();
  try {
    const [request] = ofType(c, 'permissionRequest');
    assert.ok(request, 'the request is posted to the page');
    assert.deepEqual(request.diffs, []);
    assert.deepEqual(request.options.map(o => o.optionId), ['allow-once', 'reject']);
    assert.deepEqual(agent.answers, [], 'nothing is answered before the person does');
    await c.port.deliver({ type: 'answerPermission', requestId: request.requestId, optionId: 'allow-once' });
    await turn;
    assert.deepEqual(agent.answers, [{ outcome: { outcome: 'selected', optionId: 'allow-once' } }]);
  } finally { c.dispose(); }
});
