// 28h-bugfixes 1a M8: an open never waits without limit. An agent that never answers its start or its new session is given up after the
// limit (10 seconds), the open returns, and the status line is told why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

const never = () => new Promise(() => { });

function silent(at) {
  return chatWith((input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return at === 'initialize' ? never() : { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'one', version: '1' } }; },
      async newSession() { return never(); },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  });
}

test('the limit on an open is ten seconds unless set otherwise', async () => {
  const c = silent('initialize');
  try { assert.equal(c.sessions.openLimitMs, 10_000); } finally { c.dispose(); }
});

for (const at of ['initialize', 'session/new']) {
  test(`an agent that never answers ${at}: the open returns by the limit and the status line is told why`, async () => {
    const c = silent(at);
    c.sessions.openLimitMs = 100;
    const told = [];
    c.sessions.on('open-timeout', why => told.push(why));
    try {
      const finished = await Promise.race([
        c.sessions.connectToAgent('agent').then(() => 'connected', e => e.message),
        new Promise(r => setTimeout(() => r('still waiting'), 2000)),
      ]);
      assert.match(finished, /did not answer/);
      assert.deepEqual(told.length, 1, JSON.stringify(told));
      assert.match(told[0], /did not answer/);
    } finally { c.dispose(); }
  });
}
