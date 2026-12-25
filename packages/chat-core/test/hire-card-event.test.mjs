// 28i R1.2 round 8 step 8f: the session manager says when a hire card arrives (`hire-card`, sessionId and card), so a notice
// can leave with its hire in the view and in the status bar. A card is what the agent sent; no card is no event.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

/** Runs one prompt in which the agent sends the given session updates; returns what the manager heard. */
async function heardFrom(updates) {
  const c = chatWith((input, output) => {
    const conn = new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'one', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ sessionId }) {
        for (const update of updates) await conn.sessionUpdate({ sessionId, update: { sessionId, ...update } });
        return { stopReason: 'end_turn' };
      },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  });
  try {
    await c.sessions.connectToAgent('agent');
    const cards = [];
    const loads = [];
    c.sessions.on('hire-card', (id, card) => cards.push([id, card]));
    c.sessions.on('load-error', (id, agent, why) => loads.push([id, agent, why]));
    await c.chat.sendPrompt('go');
    await new Promise(r => setTimeout(r, 100));
    return { cards, loads };
  } finally { c.dispose(); }
}

const hireCard = (extra) => ({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'hire', status: 'pending',
  _meta: { 'jawata/hire': { planId: 'P1', seat: 'developer', brain: 'b', model: 'm', state: 'running', elapsedMs: 1, tokens: 0, ...extra } } });

test('an agent update that carries a hire card makes one hire-card event whose card has planId, seat, parentPlanId and state as sent', async () => {
  const { cards } = await heardFrom([hireCard({ parentPlanId: 'L1', state: 'failed' })]);
  assert.equal(cards.length, 1);
  const [id, card] = cards[0];
  assert.equal(id, 's1');
  assert.equal(card.planId, 'P1');
  assert.equal(card.seat, 'developer');
  assert.equal(card.parentPlanId, 'L1');
  assert.equal(card.state, 'failed');
});

test('a hire card without parentPlanId gives an event whose card has no parentPlanId', async () => {
  const { cards } = await heardFrom([hireCard({})]);
  assert.equal(cards.length, 1);
  assert.equal('parentPlanId' in cards[0][1], false, 'a parentPlanId was invented');
});

test('an update without hire meta gives no hire-card event', async () => {
  const { cards } = await heardFrom([{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' } }]);
  assert.deepEqual(cards, []);
});

test('a load-error update still gives load-error and no hire-card event', async () => {
  const { cards, loads } = await heardFrom([{ sessionUpdate: 'session_info_update', _meta: { 'jawata/loadError': { agent: 'developer', why: 'developer: no program' } } }]);
  assert.deepEqual(loads, [['s1', 'developer', 'developer: no program']]);
  assert.deepEqual(cards, []);
});
