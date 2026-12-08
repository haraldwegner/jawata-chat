// 28hb-139 (his words 2026-12-08: "it says Stop all(0). If you are working I could stop you there as well"): the engine's Stop all now ends the
// principal's running turn too and says so (principal: true). The person is told the principal was stopped, beside the agents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

function agentAnswering(stopped) {
  return (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'one', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async extMethod(method) { return method === '_jawata/hire/stopAll' ? stopped : {}; },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  };
}

async function toldAfterStopAll(stopped) {
  const c = chatWith(agentAnswering(stopped));
  try {
    await c.sessions.connectToAgent('agent');
    await c.port.deliver({ type: 'stopAll' });
    return c.host.notifier.told.filter(line => line.startsWith('info: '));
  } finally { c.dispose(); }
}

test('a Stop all that ended the principal\'s turn tells the person the principal was stopped, beside the agents', async () => {
  assert.deepEqual(await toldAfterStopAll({ ok: true, principal: true, stoppedNames: ['Ida · architect'] }), ['info: Stopped the principal, Ida · architect.']);
  assert.deepEqual(await toldAfterStopAll({ ok: true, principal: true, stoppedNames: [] }), ['info: Stopped the principal.'],
    'with no agent running, the principal alone is named, not "No agent was running"');
});

test('CONTROL: a Stop all with no turn of the principal running names the agents only', async () => {
  assert.deepEqual(await toldAfterStopAll({ ok: true, principal: false, stoppedNames: ['Ida · architect'] }), ['info: Stopped Ida · architect.']);
});
