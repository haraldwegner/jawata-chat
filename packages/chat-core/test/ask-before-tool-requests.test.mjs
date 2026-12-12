// A tool request without a diff asks the person in the chat when the setting reads 'ask' (or is absent), and is allowed once at once
// when it reads 'allow'. The agent is a small fake over the SDK that asks while a prompt runs and keeps what it was answered.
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

/** A chat whose agent asks for a command with no diff; `toolRequests` is the setting, or undefined for a host that does not offer it. */
async function asking(offered, toolRequests) {
  const agent = askingAgent(offered);
  const c = chatWith(agent.run, undefined, toolRequests === undefined ? {} : { toolRequests });
  await c.sessions.connectToAgent('agent');
  const turn = c.chat.sendPrompt('go');
  await tick();
  return { agent, c, turn };
}

test('with the setting absent or at ask, a request without a diff is posted with no diffs and the agent waits until the page answers: Accept gives the allow_once choice, Reject the reject_once choice', async () => {
  for (const setting of [undefined, 'ask']) {
    for (const [choice, optionId] of [['accept', 'allow-once'], ['reject', 'reject']]) {
      const { agent, c, turn } = await asking(options, setting);
      try {
        const [request] = ofType(c, 'permissionRequest');
        assert.ok(request, `${setting ?? 'absent'}: the request is posted to the page`);
        assert.equal(request.title, 'Run a command');
        assert.deepEqual(request.diffs, []);
        assert.deepEqual(agent.answers, [], `${setting ?? 'absent'}: nothing is answered before the person does`);
        await c.port.deliver({ type: 'answerPermission', requestId: request.requestId, optionId });
        await turn;
        assert.deepEqual(agent.answers, [{ outcome: { outcome: 'selected', optionId } }], `${setting ?? 'absent'} ${choice}`);
      } finally { c.dispose(); }
    }
  }
});

test('in ask mode, for an agent that offers allow_always, allow_once and reject_once, the posted options hold only the allow_once and reject_once ids, and an answer naming allow_always is ignored and logged', async () => {
  const { agent, c, turn } = await asking(options, 'ask');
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

test('with the setting at allow, a request without a diff is answered at once with the allow_once option and the page is told nothing', async () => {
  const { agent, c, turn } = await asking(options, 'allow');
  try {
    await turn;
    assert.deepEqual(agent.answers, [{ outcome: { outcome: 'selected', optionId: 'allow-once' } }]);
    assert.deepEqual(ofType(c, 'permissionRequest'), []);
  } finally { c.dispose(); }
});

test('in ask mode with no allow_once option offered, a request without a diff is answered cancelled and the page is told nothing', async () => {
  const { agent, c, turn } = await asking(noAllowOnce, 'ask');
  try {
    await turn;
    assert.deepEqual(agent.answers, [{ outcome: { outcome: 'cancelled' } }]);
    assert.deepEqual(ofType(c, 'permissionRequest'), []);
  } finally { c.dispose(); }
});

test('in ask mode, cancelling the turn answers a waiting request without a diff as cancelled and takes the card off the page', async () => {
  const { agent, c, turn } = await asking(options, 'ask');
  try {
    await c.port.deliver({ type: 'cancelTurn' });
    await turn;
    assert.deepEqual(agent.answers, [{ outcome: { outcome: 'cancelled' } }]);
    assert.deepEqual(c.chat.snapshot().proposals, []);
    assert.equal(ofType(c, 'permissionResolved').length, 1);
  } finally { c.dispose(); }
});
