// 28i-C14-9: the deviations the stage left undeclared. Each is declared in the doc comments of chat-controller.ts and pinned here,
// so a silent change of the behaviour fails a test. Deviation (3) is addressed and pinned as the behaviour that holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';

const options = [
  { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];
const diff = { type: 'diff', path: '/w/a.txt', oldText: null, newText: 'one\n' };

/**
 * A fake agent. In each prompt it asks for permission as `askedSession` (the active session when not given), keeps the answer, and ends
 * the prompt. `calls` records every extension request and cancel it receives; `failTranscript` makes the transcript request fail.
 */
function agent({ askedSession, failTranscript = false } = {}) {
  const answers = [];
  const calls = [];
  const run = (input, output) => {
    new AgentSideConnection((conn) => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'deviations', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ sessionId }) {
        answers.push(await conn.requestPermission({ sessionId: askedSession ?? sessionId, toolCall: { toolCallId: 't', title: 'Write a.txt', content: [diff] }, options }));
        return { stopReason: 'end_turn' };
      },
      async cancel() { calls.push('cancel'); },
      async extMethod(method) {
        calls.push(method);
        if (failTranscript) { throw new Error('no transcript for this hire'); }
        return { turns: [] };
      },
    }), ndJsonStream(output, input));
  };
  return { run, answers, calls };
}

const tick = () => new Promise(r => setTimeout(r, 30));

test('deviation (1): a permission request that names ANOTHER session is still put to the page as a permissionRequest', async () => {
  const a = agent({ askedSession: 'a-session-the-chat-does-not-hold' });
  const c = chatWith(a.run);
  try {
    await c.sessions.connectToAgent('agent');
    const turn = c.chat.sendPrompt('go');
    await tick();
    const shown = c.port.toView.filter(m => m.type === 'permissionRequest');
    assert.equal(shown.length, 1, 'the proposal of the other session is posted to the active chat');
    await c.chat.handle({ type: 'answerPermission', requestId: shown[0].requestId, optionId: 'reject' });
    await turn;
    assert.deepEqual(a.answers, [{ outcome: { outcome: 'selected', optionId: 'reject' } }]);
  } finally { c.dispose(); }
});

test('deviation (2): with no page attached a proposal waits unanswered, and cancelling the turn answers it as cancelled', async () => {
  const a = agent();
  const c = chatWith(a.run);
  try {
    c.chat.attach(new RecordingPort()).dispose(); // the page is detached: no port is seated
    await c.sessions.connectToAgent('agent');
    const turn = c.chat.sendPrompt('go');
    await tick();
    assert.deepEqual(a.answers, [], 'the agent waits while no page can answer');
    await c.chat.handle({ type: 'cancelTurn' });
    await turn;
    assert.deepEqual(a.answers, [{ outcome: { outcome: 'cancelled' } }], 'cancelling answers it cancelled');
  } finally { c.dispose(); }
});

test('deviation (3), addressed: a transcript the agent cannot give is told on the agent\'s row as one turn of role missing, with the reason, and no error is posted', async () => {
  const a = agent({ failTranscript: true });
  const c = chatWith(a.run);
  try {
    await c.sessions.connectToAgent('agent');
    await c.chat.handle({ type: 'openTranscript', planId: 'p-x' });
    const told = c.port.toView.filter(m => m.type === 'hireTranscript' && m.planId === 'p-x');
    assert.equal(told.length, 1, 'the row is told once');
    assert.equal(told[0].turns.length, 1);
    assert.equal(told[0].turns[0].role, 'missing');
    assert.ok(told[0].turns[0].text.length > 0, 'and it says why');
    assert.deepEqual(c.port.toView.filter(m => m.type === 'error'), [], 'no error is posted into the chat');
    assert.deepEqual(a.calls, ['_jawata/complete/flags', '_jawata/hire/transcript'], 'the flags once when the connection opened, then the one transcript request');
  } finally { c.dispose(); }
});

test('deviation (4): with no active session, cancelling and reading a transcript send nothing to the agent and post no transcript', async () => {
  const a = agent();
  const c = chatWith(a.run);
  try {
    await c.chat.handle({ type: 'cancelTurn' });
    await c.chat.handle({ type: 'openTranscript', planId: 'p-x' });
    assert.deepEqual(a.calls, [], 'the agent is sent nothing');
    assert.deepEqual(c.port.toView.filter(m => m.type === 'hireTranscript'), [], 'no transcript is posted');
    assert.deepEqual(c.port.toView.filter(m => m.type === 'error'), [], 'no error is posted');
  } finally { c.dispose(); }
});
