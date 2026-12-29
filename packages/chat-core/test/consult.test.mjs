// 28h-bugfixes 1a M7, the consult: `/consult <topic>` has main write the prompt, runs it in a side session of the consultant, and sends
// nothing to the main conversation until the person presses Send back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

function agent() {
  const log = [];
  let sessions = 0;
  const run = (input, output) => {
    const conn = new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'two', version: '1' } }; },
      async newSession(params) { log.push(['new', params._meta ?? null]); sessions++; return { sessionId: `s${sessions}` }; },
      async extMethod(method, params) { log.push(['ext', method, params]); return { prompt: 'Look at Foo.java: is the stream closed?' }; },
      async prompt({ sessionId, prompt }) {
        const text = prompt[0].text;
        log.push(['prompt', sessionId, text]);
        const say = (body) => conn.sessionUpdate({ sessionId, update: body });
        if (sessionId !== 's1') {
          await say({ sessionUpdate: 'session_info_update', _meta: { 'jawata/consultAgent': { brain: 'Cursor-Grok', model: 'grok-4.7' } } });
        }
        await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: sessionId === 's1' ? 'noted' : /summar/i.test(text) ? 'SUMMARY: not closed, and we agreed to close it' : 'It is not closed.' } });
        return { stopReason: 'end_turn' };
      },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  };
  return { run, log };
}

async function connected() {
  const a = agent();
  const c = chatWith(a.run);
  await c.sessions.connectToAgent('agent');
  return { a, c };
}

const mainPrompts = (log) => log.filter(e => e[0] === 'prompt' && e[1] === 's1').map(e => e[2]);
const texts = (entries) => entries.map(e => e.kind === 'user' ? e.text : e.turn.parts.map(p => p.text ?? '').join(''));

test('/consult asks main to write the prompt, runs it in a consult session of its own, and sends main nothing', async () => {
  const { a, c } = await connected();
  try {
    await c.port.deliver({ type: 'openSide', thread: 'consult', text: 'the stream in Foo' });
    const state = c.chat.snapshot();
    assert.deepEqual(a.log.filter(e => e[0] === 'ext'), [['ext', '_jawata/complete/flags', { useList: true, useModel: true }], ['ext', '_jawata/consult/brief', { sessionId: 's1', topic: 'the stream in Foo' }]], 'the flags are sent once, when the connection opened, before the brief');
    assert.deepEqual(a.log.filter(e => e[0] === 'new').map(e => e[1]), [null, { 'jawata/side': true, 'jawata/consult': true }]);
    assert.deepEqual(a.log.filter(e => e[0] === 'prompt'), [['prompt', 's2', 'Look at Foo.java: is the stream closed?']]);
    assert.ok(texts(state.consult.entries).includes('It is not closed.'), JSON.stringify(state.consult.entries));
    assert.equal(state.consult.agent, 'Cursor-Grok · grok-4.7');
    assert.equal(state.side, null, 'btw was opened by a consult');
    assert.deepEqual(state.entries, [], 'the main conversation got something');
  } finally { c.dispose(); }
});

test('a further question goes to the same consult session, with no new prompt from main', async () => {
  const { a, c } = await connected();
  try {
    await c.port.deliver({ type: 'openSide', thread: 'consult', text: 'the stream in Foo' });
    await c.port.deliver({ type: 'askSide', thread: 'consult', text: 'and in Bar?' });
    assert.deepEqual(a.log.filter(e => e[0] === 'prompt').map(e => [e[1], e[2]]).at(-1), ['s2', 'and in Bar?']);
    assert.deepEqual(a.log.filter(e => e[0] === 'ext').map(e => e[1]), ['_jawata/complete/flags', '_jawata/consult/brief'], 'the flags once, and the one brief');
    assert.equal(a.log.filter(e => e[0] === 'new').length, 2);
  } finally { c.dispose(); }
});

test('Send back asks the consultant for a summary of findings and discussion and delivers that once to main', async () => {
  const { a, c } = await connected();
  try {
    await c.port.deliver({ type: 'openSide', thread: 'consult', text: 'the stream in Foo' });
    await c.port.deliver({ type: 'sendBack' });
    const asked = a.log.filter(e => e[0] === 'prompt' && e[1] === 's2').map(e => e[2]).at(-1);
    assert.match(asked, /findings/i);
    assert.match(asked, /discuss/i);
    assert.equal(mainPrompts(a.log).length, 1, JSON.stringify(mainPrompts(a.log)));
    assert.match(mainPrompts(a.log)[0], /consultant/i);
    assert.match(mainPrompts(a.log)[0], /SUMMARY: not closed, and we agreed to close it/);
  } finally { c.dispose(); }
});

test('closing the consult leaves btw as it is, and the next consult begins afresh', async () => {
  const { a, c } = await connected();
  try {
    await c.port.deliver({ type: 'askSide', text: 'by the way' });
    await c.port.deliver({ type: 'openSide', thread: 'consult', text: 'one' });
    await c.port.deliver({ type: 'closeSide', thread: 'consult' });
    assert.equal(c.chat.snapshot().consult, null);
    assert.notEqual(c.chat.snapshot().side, null, 'closing the consult closed btw');
    await c.port.deliver({ type: 'openSide', thread: 'consult', text: 'two' });
    assert.deepEqual(a.log.filter(e => e[0] === 'ext').map(e => e[1]), ['_jawata/complete/flags', '_jawata/consult/brief', '_jawata/consult/brief'], 'the flags once, then one brief for each consult');
  } finally { c.dispose(); }
});
