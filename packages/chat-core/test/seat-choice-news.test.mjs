// The role pick the engine sends as a session_info_update in _meta['jawata/seatChoice'] reaches the page as a seatChoice,
// on the active session only; a title update still passes on as before, and the old kind jawata_seat_choice is no longer read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatWith } from '../dist/test-support.js';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';

const NEWS = { seat: 'pm', brain: 'claude', model: 'claude-opus-5-5', applies: 'applies from the next hire of this seat' };

/** A chat whose agent, on each prompt, sends the given updates (sessionId, update) in order. */
function chatSending(updates) {
  const c = chatWith((input, output) => {
    const conn = new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'one', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt() {
        for (const u of updates) { await conn.sessionUpdate(u); }
        return { stopReason: 'end_turn' };
      },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  });
  return c;
}

async function run(updates) {
  const c = chatSending(updates);
  await c.sessions.connectToAgent('agent');
  c.port.toView.length = 0;
  await c.chat.sendPrompt('go');
  await new Promise(r => setTimeout(r, 100));
  return c;
}

const news = (sessionId) => ({ sessionId, update: { sessionUpdate: 'session_info_update', _meta: { 'jawata/seatChoice': NEWS } } });

test('the seat choice news on the active session posts a seatChoice with its four fields', async () => {
  const c = await run([news('s1')]);
  try {
    const told = c.port.toView.filter(m => m.type === 'seatChoice');
    assert.equal(told.length, 1, 'the page was not told the choice');
    assert.deepEqual({ seat: told[0].seat, brain: told[0].brain, model: told[0].model, applies: told[0].applies }, NEWS);
    assert.deepEqual(c.chat.snapshot().seatChoices.pm, { brain: 'claude', model: 'claude-opus-5-5' }, 'the view state does not hold the choice');
    assert.equal(c.port.toView.some(m => m.type === 'sessionUpdate'), false, 'the news was passed on as a session update');
  } finally { c.dispose(); }
});

test('the same news on another session posts nothing', async () => {
  const c = await run([news('other')]);
  try {
    assert.equal(c.port.toView.filter(m => m.type === 'seatChoice').length, 0);
    assert.deepEqual(c.chat.snapshot().seatChoices, {}, 'the view state holds a choice for another session');
  } finally { c.dispose(); }
});

test('a session_info_update that carries only a title still reaches the session as before', async () => {
  const c = await run([{ sessionId: 's1', update: { sessionUpdate: 'session_info_update', title: 'Named' } }]);
  try {
    assert.equal(c.port.toView.filter(m => m.type === 'seatChoice').length, 0, 'a title is not a seat choice');
    const passed = c.port.toView.filter(m => m.type === 'sessionUpdate');
    assert.equal(passed.length, 1, 'the title update was not passed on');
    assert.equal(passed[0].update.title, 'Named');
  } finally { c.dispose(); }
});

test('the old update kind jawata_seat_choice with the same members posts no seatChoice', async () => {
  const c = await run([{ sessionId: 's1', update: { sessionUpdate: 'jawata_seat_choice', seat: 'pm', brain: 'claude', model: 'claude-opus-5-5', applies: 'x' } }]);
  try {
    assert.equal(c.port.toView.filter(m => m.type === 'seatChoice').length, 0, 'the retired kind is still read');
  } finally { c.dispose(); }
});
