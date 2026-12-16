// 28i B1 C1-a: a chat that declares its window hands the window's folders and id to the engine when it opens a session, as `_meta`
// keys (`jawata/folders`, `jawata/window`). A host with no window sends no such keys. The agent is a small fake: it records what it is
// asked and never starts a real agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

/** A fake agent with the given capabilities that records each session it is asked for or to load or resume: [method, cwd or sessionId, _meta]. */
function recordingAgent(agentCapabilities = {}) {
  const log = [];
  let count = 0;
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities, agentInfo: { name: 'window', version: '1' } }; },
      async newSession(params) { log.push(['new', params.cwd, params._meta ?? null]); count++; return { sessionId: `s${count}` }; },
      async loadSession(params) { log.push(['load', params.sessionId, params._meta ?? null]); return {}; },
      async resumeSession(params) { log.push(['resume', params.sessionId, params._meta ?? null]); return {}; },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  };
  return { run, log };
}

const WINDOW = { folders: ['/w/a', '/w/b'], id: 'win-1' };
const WINDOW_META = { 'jawata/folders': ['/w/a', '/w/b'], 'jawata/window': 'win-1' };

test('a chat declared with a window sends its folders and window id on the main session/new, and the cwd is unchanged', async () => {
  const agent = recordingAgent();
  const c = chatWith(agent.run, undefined, undefined, WINDOW);
  try {
    await c.sessions.connectToAgent('agent');
    const news = agent.log.filter(e => e[0] === 'new');
    assert.equal(news.length, 1);
    assert.deepEqual(news[0][2], WINDOW_META);
    assert.equal(news[0][1], '/workspace', 'the cwd is still the workspace');
  } finally { c.dispose(); }
});

test('a window declared chat sends the same window keys on session/load', async () => {
  const agent = recordingAgent({ loadSession: true });
  const c = chatWith(agent.run, undefined, undefined, WINDOW);
  try {
    await c.sessions.loadSession('agent', 's9');
    const loads = agent.log.filter(e => e[0] === 'load');
    assert.equal(loads.length, 1);
    assert.deepEqual(loads[0][2], WINDOW_META);
  } finally { c.dispose(); }
});

test('a window declared chat sends the same window keys on session/resume when the agent can only resume', async () => {
  const agent = recordingAgent({ sessionCapabilities: { resume: {} } });
  const c = chatWith(agent.run, undefined, undefined, WINDOW);
  try {
    await c.sessions.open('agent', 's9');
    const resumes = agent.log.filter(e => e[0] === 'resume');
    assert.equal(resumes.length, 1);
    assert.deepEqual(resumes[0][2], WINDOW_META);
  } finally { c.dispose(); }
});

test('a side session carries the side key and the window keys; a consult session carries the side key, the consult key and the window keys', async () => {
  const agent = recordingAgent();
  const c = chatWith(agent.run, undefined, undefined, WINDOW);
  try {
    await c.sessions.connectToAgent('agent');
    await c.port.deliver({ type: 'askSide', text: 'what is the time' });
    await c.sessions.askSide('the stream in Foo', 'consult');
    const news = agent.log.filter(e => e[0] === 'new').map(e => e[2]);
    assert.deepEqual(news, [
      WINDOW_META,
      { 'jawata/side': true, ...WINDOW_META },
      { 'jawata/side': true, 'jawata/consult': true, ...WINDOW_META },
    ]);
  } finally { c.dispose(); }
});

test('a window with folders and no id sends the folders key only, with no window key', async () => {
  const agent = recordingAgent();
  const c = chatWith(agent.run, undefined, undefined, { folders: ['/w/a'] });
  try {
    await c.sessions.connectToAgent('agent');
    const news = agent.log.filter(e => e[0] === 'new');
    assert.deepEqual(news[0][2], { 'jawata/folders': ['/w/a'] });
    assert.ok(!('jawata/window' in news[0][2]), 'no window key');
  } finally { c.dispose(); }
});

test('a window with an empty folder list and an id sends the window key only, with no folders key', async () => {
  const agent = recordingAgent();
  const c = chatWith(agent.run, undefined, undefined, { folders: [], id: 'win-1' });
  try {
    await c.sessions.connectToAgent('agent');
    const news = agent.log.filter(e => e[0] === 'new');
    assert.deepEqual(news[0][2], { 'jawata/window': 'win-1' });
    assert.ok(!('jawata/folders' in news[0][2]), 'no folders key');
  } finally { c.dispose(); }
});

test('a host that declares no window sends no _meta on session/new, and only the side key on the side session', async () => {
  const agent = recordingAgent();
  const c = chatWith(agent.run);
  try {
    await c.sessions.connectToAgent('agent');
    await c.port.deliver({ type: 'askSide', text: 'what is the time' });
    const news = agent.log.filter(e => e[0] === 'new').map(e => e[2]);
    assert.deepEqual(news, [null, { 'jawata/side': true }]);
  } finally { c.dispose(); }
});
