// P6: a permission card whose title is a bare label names the tool and its target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

const options = [
  { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];
const NOTHING = 'A tool call with no name and no target: the agent sent nothing the chat can show';

test('P6 A: a bare title is completed with tool, action and target', async () => {
  const { permissionTitle } = await import('../dist/permission-title.js');
  const request = {
    sessionId: 's',
    toolCall: { toolCallId: 't', name: 'mcp__jawata__files', title: 'Run the command:', rawInput: { action: 'write', path: '/p/evidence.md', content: 'x' } },
    options,
  };
  assert.equal(permissionTitle(request), 'mcp__jawata__files write: /p/evidence.md');
});

test('P6 B: without a tool name the words A tool call stand', async () => {
  const { permissionTitle } = await import('../dist/permission-title.js');
  const request = { sessionId: 's', toolCall: { toolCallId: 't', title: 'Run the command: ', rawInput: { path: '/p/e.md' } }, options };
  assert.equal(permissionTitle(request), 'A tool call: /p/e.md');
});

test('P6 C: a title that says what is asked is not changed', async () => {
  const { permissionTitle } = await import('../dist/permission-title.js');
  const request = {
    sessionId: 's',
    toolCall: { toolCallId: 't', title: 'Run the command: mvn -q verify', rawInput: { command: 'mvn -q verify' } },
    options,
  };
  assert.equal(permissionTitle(request), 'Run the command: mvn -q verify');
});

test('P6 D: nothing to show is said in a sentence, never a bare label', async () => {
  const { permissionTitle } = await import('../dist/permission-title.js');
  const bare = { sessionId: 's', toolCall: { toolCallId: 't', title: 'Run the command:', rawInput: {} }, options };
  assert.equal(permissionTitle(bare), NOTHING);
  const none = { sessionId: 's', options };
  assert.equal(permissionTitle(none), NOTHING);
});

test('P6 E: the first location is the target when rawInput holds none', async () => {
  const { permissionTitle } = await import('../dist/permission-title.js');
  const request = {
    sessionId: 's',
    toolCall: { toolCallId: 't', title: '', locations: [{ path: '/q/z.txt' }] },
    options,
  };
  assert.equal(permissionTitle(request), 'A tool call: /q/z.txt');
});

test('P6 F: a title with no colon at its end is kept even when rawInput holds a path', async () => {
  const { permissionTitle } = await import('../dist/permission-title.js');
  const request = { sessionId: 's', toolCall: { toolCallId: 't', title: 'Run a command', rawInput: { path: '/p/e.md' } }, options };
  assert.equal(permissionTitle(request), 'Run a command');
});

test('P6 G: the card of a request with no diff carries the completed title through the chat', async () => {
  const answers = [];
  const run = (input, output) => {
    new AgentSideConnection((conn) => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'asking', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ sessionId }) {
        answers.push(await conn.requestPermission({
          sessionId,
          toolCall: { toolCallId: 't', title: 'Run the command: ', rawInput: { action: 'write', path: '/p/evidence.md', content: 'x' } },
          options,
        }));
        return { stopReason: 'end_turn' };
      },
      async cancel() { /* the answer is what ends the prompt */ },
    }), ndJsonStream(output, input));
  };
  const c = chatWith(run);
  await c.sessions.connectToAgent('agent');
  const turn = c.chat.sendPrompt('go');
  await new Promise(r => setTimeout(r, 30));
  try {
    const [request] = c.port.toView.filter(m => m.type === 'permissionRequest');
    assert.ok(request, 'the request is posted to the page');
    assert.equal(request.title, 'A tool call write: /p/evidence.md');
    assert.deepEqual(request.diffs, []);
    await c.port.deliver({ type: 'answerPermission', requestId: request.requestId, optionId: 'reject' });
    await turn;
  } finally { c.dispose(); }
});
