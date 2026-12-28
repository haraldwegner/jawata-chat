// The word request carries the conversation's context, as the phrase request does: completeWords goes through the chat's
// real ACP client to a stand-in engine process that the test starts itself. The stand-in answers _jawata/complete by
// echoing the params it got, as JSON, in candidates[0]; it gives the agent's answer to the prompt 'hello there'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { chatWith } from '../dist/test-support.js';

// The stand-in engine, written into a fresh folder under the system temp folder. It loads the SDK by its file URL, since it runs outside the repository.
const SDK_URL = import.meta.resolve('@agentclientprotocol/sdk');
const AGENT_SOURCE = `
const { AgentSideConnection, RequestError, ndJsonStream } = await import(${JSON.stringify(SDK_URL)});
const { Readable, Writable } = await import('node:stream');
const sessionId = 'stand-in';
let conn;
conn = new AgentSideConnection(() => ({
  async initialize() { return { protocolVersion: 1, agentCapabilities: {}, authMethods: [] }; },
  async newSession() { return { sessionId }; },
  async prompt(params) {
    const text = params.prompt.map(p => p.text ?? '').join('');
    if (text === 'hello there') {
      await conn.sessionUpdate({ sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi, how can I help?' } } });
    }
    return { stopReason: 'end_turn' };
  },
  async cancel() { /* nothing runs */ },
  async extMethod(method, params) {
    if (method.replace(/^_/, '') !== 'jawata/complete') { throw new RequestError(-32601, 'Method not found'); }
    const answer = { candidates: [JSON.stringify(params)] };
    if (params.requestId !== undefined) { answer.requestId = params.requestId; answer.done = true; }
    return answer;
  },
}), ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
`;
const folder = mkdtempSync(join(tmpdir(), 'complete-words-context-'));
const agentPath = join(folder, 'stand-in-engine.mjs');
writeFileSync(agentPath, AGENT_SOURCE);

/** An agent runner that starts the stand-in engine process; the started children are kept in `children` so the test ends them. */
function standInEngine(children) {
  return (input, output) => {
    const child = spawn(process.execPath, [agentPath], { stdio: ['pipe', 'pipe', 'inherit'] });
    children.push(child);
    input.pipeTo(Writable.toWeb(child.stdin)).catch(() => {});
    Readable.toWeb(child.stdout).pipeTo(output).catch(() => {});
  };
}

/** A chat connected to the stand-in engine, its view messages cleared so the test sees only what follows. */
async function connectedChat(children) {
  const c = chatWith(standInEngine(children));
  await c.sessions.connectToAgent('agent');
  c.port.toView.length = 0;
  return c;
}

/** The params of the engine's grey-text requests the chat sent, in order. */
const asked = (c) => c.host.traffic
  .filter(t => t.direction === 'send' && t.message.method === '_jawata/complete')
  .map(t => t.message.params);

test('(1) a word request and a phrase request in one conversation reach the engine with the same context', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'sendPrompt', text: 'hello there' });
    await c.port.deliver({ type: 'completeWords', before: 'fix th' });
    await c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    const requests = asked(c);
    assert.equal(requests.length, 2, `two requests expected, got ${requests.length}`);
    const [word, phrase] = requests;
    assert.equal('requestId' in word, false, 'the first request is the word request');
    assert.deepEqual(phrase.context, { user: 'hello there', agent: 'Hi, how can I help?' }, 'the phrase carries the conversation');
    assert.deepEqual(word.context, phrase.context, 'the word request carries the same context as the phrase request');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(2) a word request in a chat with no conversation reaches the engine with no context key', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'fix the ', prefix: 'te' });
    const [word] = asked(c);
    assert.equal(word.before, 'fix the ');
    assert.equal('context' in word, false, 'no context key without a conversation');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(3) sessions.completeWords called with three arguments sends no context key', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.sessions.completeWords(c.sessions.getActiveSessionId(), 'x ', undefined);
    const [word] = asked(c);
    assert.equal(word.before, 'x ');
    assert.equal('context' in word, false, 'three arguments send no context key');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});
