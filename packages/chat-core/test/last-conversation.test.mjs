// His ruling, 2026-11-25: each window reopens, after a restart, the conversation it was showing, with the agent that conversation was held
// with; a window with nothing remembered starts a new one on the default agent. A "window" here is one memory (the port a host keeps per
// window); a restart is a second chat built on the same memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, RequestError, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';

const BRAINS = ['claude-code|opus', 'claude-code|sonnet', 'cursor|grok'];
const row = (value) => ({
  id: 'principal-brain', name: 'Brain of the principal', category: 'model', type: 'select', currentValue: value,
  options: BRAINS.map(v => ({ value: v, name: v })),
});

/**
 * An agent as the jawata agent behaves: it starts every process on its default brain, loads a session on that brain, and takes a pick of
 * the principal's brain through the session's option. `log` keeps what it was asked.
 */
function agent({ start = 'claude-code|opus', ids = 's', load = true, resume = false, gone = false, offered = BRAINS, nameOnly = false, gate, hangs, trickle = 0, stuckPick = false, held, heldNew, gates = {}, heldStart, holdAfter = 1, firstNew, firstStartHangs = false, firstStart } = {}) {
  const log = [];
  let brain = start;
  let count = 0;
  let started = 0;
  let asked = 0;
  let connection;
  const shown = () => row(nameOnly ? brain.split('|')[0] : brain);
  const run = (input, output) => {
    new AgentSideConnection((conn) => {
      connection = conn;
      return {
        async initialize() {
          if (++started > holdAfter) { await heldStart; }
          if (started === 1 && firstStartHangs) { await new Promise(() => {}); }
          if (started === 1) { await firstStart; }
          return { protocolVersion: 1, agentCapabilities: { loadSession: load, sessionCapabilities: resume ? { resume: {} } : {} }, agentInfo: { name: 'fake', version: '1' } };
        },
        async newSession() {
          log.push('new');
          // the first ask for a new session waits for `firstNew`, and fails when it settles with an error
          if (++asked === 1 && firstNew) { await firstNew; }
          if (heldNew && count >= 1) { await heldNew; }
          return { sessionId: `${ids}${++count}`, configOptions: [row(brain)] };
        },
        async loadSession({ sessionId }) {
          log.push(`load ${sessionId}`);
          await gate;
          await gates[sessionId];
          if (sessionId === hangs) { await new Promise(() => {}); }
          for (let i = 0; i < trickle; i++) {
            await new Promise(r => setTimeout(r, 40));
            await conn.sessionUpdate({ sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `part ${i} ` } } });
          }
          if (gone) { throw new RequestError(-32602, `No recorded session:\n${sessionId}`); }
          await conn.sessionUpdate({ sessionId, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: `earlier in ${sessionId}` } } });
          return { configOptions: [shown()] };
        },
        async resumeSession({ sessionId }) {
          log.push(`resume ${sessionId}`);
          if (sessionId === hangs) { await new Promise(() => {}); }
          if (sessionId === held?.id) { await held.gate; }
          return { configOptions: [shown()] };
        },
        async setSessionConfigOption({ value, _meta }) {
          // a set the window makes to reopen is marked, so the engine does not store it as the person's default
          log.push(`brain ${value}${_meta?.['jawata/restore'] ? ' (restore)' : ''}`);
          if (stuckPick) { await new Promise(() => {}); }
          if (!offered.includes(value)) { throw new RequestError(-32602, `A brain the registry offers, not: ${value}`); }
          brain = value;
          return { configOptions: [shown()] };
        },
        async prompt() { log.push('prompt'); return { stopReason: 'end_turn' }; },
        async cancel() { /* nothing runs */ },
      };
    }, ndJsonStream(output, input));
  };
  return { run, log, starts: () => started, say: (sessionId, update) => connection.sessionUpdate({ sessionId, update }) };
}

/** What a host keeps for one window. */
function windowMemory(value) {
  const memory = { value, load: () => memory.value, save: (next) => { memory.value = next; } };
  return memory;
}

/** The window as it starts: a chat on the window's memory, with its agent. */
function openWindow(memory, a) {
  return chatWith(a.run, new RecordingPort(), { lastConversation: memory });
}

const errorsIn = (c) => c.chat.snapshot().entries.filter(e => e.kind === 'error').map(e => e.message);
const brainShown = (c) => c.chat.snapshot().session?.configOptions?.find(o => o.id === 'principal-brain')?.currentValue;
const userTexts = (c) => JSON.stringify(c.chat.snapshot().entries);
const tick = () => new Promise(r => setTimeout(r, 40));

/** One run of a window: connect, do what the person does, close. */
async function oneRun(memory, a, does) {
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    await does(c);
    await tick();
  } finally { c.dispose(); }
}

test('restart: the window reopens the conversation it was typed into, and starts no new one', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent(), c => c.chat.sendPrompt('hello'));
  const a = agent();
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['load s1']);
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    assert.match(userTexts(c), /earlier in s1/);
    assert.deepEqual(errorsIn(c), []);
  } finally { c.dispose(); }
});

test('restart: it comes back with the agent it was held with, not the default the new process starts on, and the page shows it', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent(), async c => {
    await c.port.deliver({ type: 'setConfigOption', configId: 'principal-brain', value: 'cursor|grok' });
    await c.chat.sendPrompt('hello');
  });
  const a = agent({ start: 'claude-code|opus' });
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['load s1', 'brain cursor|grok (restore)']);
    assert.equal(brainShown(c), 'cursor|grok');
  } finally { c.dispose(); }
});

test('restart: an agent that is already the one it was held with is not picked again (a pick also changes the stored default)', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent(), c => c.chat.sendPrompt('hello'));
  const a = agent();
  await oneRun(memory, a, async () => {});
  assert.deepEqual(a.log, ['load s1']);
});

test('the agent naming its brain without the model, before its own session is open, does not erase the remembered model', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent({ start: 'claude-code|sonnet' }), c => c.chat.sendPrompt('hello'));
  const a = agent({ start: 'claude-code|opus', nameOnly: true });
  await oneRun(memory, a, c => c.chat.sendPrompt('again'));
  assert.deepEqual(a.log, ['load s1', 'brain claude-code|sonnet (restore)', 'prompt']);
  assert.equal(memory.value.agent, 'claude-code|sonnet');
});

test('a model picked before the new brain has opened its session is remembered with its model', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent({ nameOnly: true, start: 'claude-code' }), async c => {
    await c.chat.sendPrompt('hello');
    await c.port.deliver({ type: 'setConfigOption', configId: 'principal-brain', value: 'cursor|grok' });
  });
  assert.equal(memory.value.agent, 'cursor|grok');
});

test('an agent that changes its own brain row during the conversation is remembered', async () => {
  const memory = windowMemory();
  const a = agent();
  await oneRun(memory, a, async c => {
    await c.chat.sendPrompt('hello');
    await a.say('s1', { sessionUpdate: 'config_option_update', configOptions: [row('claude-code|sonnet')] });
  });
  assert.equal(memory.value.agent, 'claude-code|sonnet');
});

test('two windows have two last conversations: each reopens its own', async () => {
  const left = windowMemory();
  const right = windowMemory();
  await oneRun(left, agent({ ids: 'left-' }), c => c.chat.sendPrompt('hello'));
  await oneRun(right, agent({ ids: 'right-' }), c => c.chat.sendPrompt('hello'));
  const a = agent();
  const b = agent();
  await oneRun(left, a, async () => {});
  await oneRun(right, b, async () => {});
  assert.deepEqual(a.log, ['load left-1']);
  assert.deepEqual(b.log, ['load right-1']);
});

test('nothing remembered: a new conversation on the agent\'s default, no pick and nothing said', async () => {
  const memory = windowMemory();
  const a = agent();
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['new']);
    assert.deepEqual(errorsIn(c), []);
    assert.equal(memory.value, undefined, 'a conversation never typed in is not remembered');
  } finally { c.dispose(); }
});

test('the conversation is gone: a new one is started, one plain line says why, and the remembered one is kept until the person types', async () => {
  const memory = windowMemory({ sessionId: 'old', agent: 'claude-code|opus' });
  const a = agent({ gone: true });
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['load old', 'new']);
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    const said = errorsIn(c);
    assert.equal(said.length, 1, said.join(' | '));
    assert.match(said[0], /^The last conversation could not be reopened: .*No recorded session: old.* This is a new one\.$/);
    assert.ok(!said[0].includes('\n'), 'one line');
    assert.deepEqual(memory.value, { sessionId: 'old', agent: 'claude-code|opus' });
    await c.chat.sendPrompt('hello');
    assert.equal(memory.value.sessionId, 's1', 'typed into: it is the window\'s conversation now');
  } finally { c.dispose(); }
});

test('its agent is not available: a new conversation, and the line names the agent and the engine\'s reason', async () => {
  const memory = windowMemory({ sessionId: 'old', agent: 'cursor|grok' });
  const a = agent({ offered: ['claude-code|opus'] });
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['load old', 'brain cursor|grok (restore)', 'new']);
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    assert.doesNotMatch(userTexts(c), /earlier in old/, 'the conversation that could not be reopened is not left on the page');
    const said = errorsIn(c);
    assert.equal(said.length, 1, said.join(' | '));
    assert.match(said[0], /could not be reopened: its agent cursor\|grok is not available \(A brain the registry offers/);
    assert.deepEqual(memory.value, { sessionId: 'old', agent: 'cursor|grok' });
  } finally { c.dispose(); }
});

test('the engine refuses and no new conversation can be started either: the line still says why, and claims no new one', async () => {
  const memory = windowMemory({ sessionId: 'old' });
  const c = chatWith((_input, output) => { void output.getWriter().close(); }, new RecordingPort(), { lastConversation: memory });
  try {
    await c.chat.flow.connect();
    const said = errorsIn(c);
    assert.equal(said.length, 1, said.join(' | '));
    assert.match(said[0], /^The last conversation could not be reopened: /);
    assert.doesNotMatch(said[0], /new one/);
    assert.deepEqual(memory.value, { sessionId: 'old' });
  } finally { c.dispose(); }
});

test('New chat is the person\'s choice: nothing older comes back after a restart, typed into or not', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent(), async c => {
    await c.chat.sendPrompt('hello');
    await c.chat.flow.newConversation();
  });
  const a = agent();
  await oneRun(memory, a, async () => {});
  assert.deepEqual(a.log, ['new']);
});

test('New chat declined at the question keeps what is remembered', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent(), async c => {
    await c.chat.sendPrompt('hello');
    c.host.chooser.answer = false;
    await c.chat.flow.newConversation();
  });
  assert.equal(memory.value.sessionId, 's1');
});

test('New chat with no session open (the start did not connect) starts a new one and does not reopen the older one', async () => {
  const memory = windowMemory({ sessionId: 'old' });
  const a = agent();
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.newConversation();
    assert.deepEqual(a.log, ['new']);
    assert.equal(memory.value, undefined);
  } finally { c.dispose(); }
});

test('Restart agent is a new conversation: nothing older comes back', async () => {
  const memory = windowMemory();
  await oneRun(memory, agent(), async c => {
    await c.chat.sendPrompt('hello');
    await c.chat.flow.restart();
  });
  assert.equal(memory.value, undefined);
});

test('a conversation opened from History is what the window shows by choice: it comes back, typed into or not', async () => {
  const memory = windowMemory({ sessionId: 'old' });
  await oneRun(memory, agent(), c => c.chat.flow.open('picked'));
  const a = agent();
  await oneRun(memory, a, async () => {});
  assert.deepEqual(a.log, ['load picked']);
});

test('a History open that fails leaves what is remembered', async () => {
  const memory = windowMemory({ sessionId: 'old' });
  const c = openWindow(memory, agent({ gone: true }));
  try {
    await c.chat.flow.open('picked');
    assert.deepEqual(memory.value, { sessionId: 'old' });
  } finally { c.dispose(); }
});

test('reopening is for the start only: after a Disconnect, Connect opens a new conversation as before', async () => {
  const memory = windowMemory();
  const a = agent();
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    await c.chat.sendPrompt('hello');
    await c.chat.flow.disconnect();
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['new', 'prompt', 'new']);
  } finally { c.dispose(); }
});

test('an agent that can only resume is asked to resume, and the person is told the earlier messages are not shown', async () => {
  const memory = windowMemory({ sessionId: 'old', agent: 'claude-code|opus' });
  const a = agent({ load: false, resume: true });
  const c = openWindow(memory, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['resume old']);
    assert.ok(c.host.notifier.told.includes('info: Resumed the session; its earlier messages are not shown.'), c.host.notifier.told.join(' | '));
  } finally { c.dispose(); }
});

/** A window whose reopen is held in the agent's load until `release`. */
async function heldReopen(heldWith) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const memory = windowMemory({ sessionId: 'old', ...(heldWith ? { agent: heldWith } : {}) });
  const a = agent({ gate });
  const c = openWindow(memory, a);
  const connecting = c.chat.flow.connect();
  for (let i = 0; i < 100 && !a.log.includes('load old'); i++) { await tick(); }
  return { a, c, memory, connecting, release };
}

test('a message sent while the reopen is under way waits for it: it goes to that conversation, on its agent', async () => {
  const { a, c, connecting, release } = await heldReopen('cursor|grok');
  try {
    const sent = c.chat.sendPrompt('hello');
    await tick();
    release();
    await Promise.all([connecting, sent]);
    assert.deepEqual(a.log, ['load old', 'brain cursor|grok (restore)', 'prompt']);
    assert.deepEqual(errorsIn(c), []);
  } finally { c.dispose(); }
});

test('an agent picked while the reopen is under way is the person\'s later choice: the reopen does not put the older one back over it', async () => {
  const { a, c, connecting, release } = await heldReopen('cursor|grok');
  try {
    const picked = c.port.deliver({ type: 'setConfigOption', configId: 'principal-brain', value: 'claude-code|sonnet' });
    await tick();
    release();
    await Promise.all([connecting, picked]);
    await tick();
    assert.deepEqual(a.log, ['load old', 'brain cursor|grok (restore)', 'brain claude-code|sonnet']);
  } finally { c.dispose(); }
});

test('a second Connect while the reopen is under way is the same reopen', async () => {
  const { a, c, connecting, release } = await heldReopen();
  try {
    const second = c.chat.flow.connect();
    release();
    await Promise.all([connecting, second]);
    assert.deepEqual(a.log, ['load old']);
  } finally { c.dispose(); }
});

test('New chat while the reopen is under way waits for it, then starts the new one, and says nothing of a failure', async () => {
  const { a, c, memory, connecting, release } = await heldReopen();
  try {
    const chosen = c.chat.flow.newConversation();
    await tick();
    release();
    await Promise.all([connecting, chosen]);
    assert.deepEqual(a.log, ['load old', 'new']);
    assert.deepEqual(errorsIn(c), []);
    assert.equal(memory.value, undefined);
  } finally { c.dispose(); }
});

test('Disconnect while the reopen is under way ends it: no new conversation is started behind the person\'s back', async () => {
  const { a, c, memory, connecting, release } = await heldReopen();
  try {
    await c.chat.flow.disconnect();
    release();
    await connecting;
    await tick();
    assert.deepEqual(a.log, ['load old']);
    assert.equal(c.sessions.getActiveSessionId(), null);
    assert.deepEqual(errorsIn(c), []);
    assert.deepEqual(memory.value, { sessionId: 'old' });
  } finally { c.dispose(); }
});

// A killed process closes its output, which is what fails the request the chat is still waiting for. The in-memory host closes
// nothing on its own, so this agent's output is passed through a stream the test can end when the chat kills the agent.
test('Disconnect ends a reopen the agent never answers: what was sent is not left waiting, and nothing else hangs on it', async () => {
  const a = agent({ gate: new Promise(() => {}) });
  let processOutput;
  const dying = (input, output) => {
    const pipe = new TransformStream({ start: controller => { processOutput = controller; } });
    void pipe.readable.pipeTo(output).catch(() => {});
    a.run(input, pipe.writable);
  };
  const c = chatWith(dying, new RecordingPort(), { lastConversation: windowMemory({ sessionId: 'old' }) });
  c.host.agents.onClosed(() => processOutput.terminate());
  const within = (promise) => Promise.race([promise.then(() => 'ended'), new Promise(r => setTimeout(() => r('still waiting'), 1500))]);
  try {
    const connecting = c.chat.flow.connect();
    for (let i = 0; i < 100 && !a.log.includes('load old'); i++) { await tick(); }
    const sent = c.chat.sendPrompt('hello');
    await c.chat.flow.disconnect();
    assert.deepEqual([await within(connecting), await within(sent)], ['ended', 'ended']);
    assert.equal(c.chat.flow.waiting, undefined);
    assert.ok(!a.log.includes('prompt'), 'a message went to a conversation that was disconnected');
  } finally { c.dispose(); }
});

test('a reopen the agent never answers is given up after its time limit: a new conversation, one line why, and a late answer changes nothing', async () => {
  let release;
  const a = agent({ gate: new Promise(resolve => { release = resolve; }) });
  const c = openWindow(windowMemory({ sessionId: 'old' }), a);
  c.sessions.openLimitMs = 100;
  const timedOut = [];
  c.sessions.on('open-timeout', why => timedOut.push(why));
  try {
    const finished = await Promise.race([c.chat.flow.connect().then(() => 'done'), new Promise(r => setTimeout(() => r('still waiting'), 2000))]);
    assert.equal(finished, 'done');
    // 28h-bugfixes 1a M8: the status line is told too, not only the chat
    assert.equal(timedOut.length, 1, timedOut.join(' | '));
    assert.deepEqual(a.log, ['load old', 'new']);
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    assert.match(errorsIn(c).join(' | '), /could not be reopened: the agent did not answer.* This is a new one\./);
    release();
    await tick();
    await c.chat.sendPrompt('hello');
    assert.equal(c.sessions.getActiveSessionId(), 's1', 'a late answer took over the window');
    assert.doesNotMatch(userTexts(c), /earlier in old/, 'the late conversation reached the page');
    assert.match(userTexts(c), /hello/, 'what is typed now reaches the page: nothing is still held back for the old load');
  } finally { c.dispose(); }
});

test('the time limit is on silence: a replay that keeps arriving longer than the limit is not given up', async () => {
  const a = agent({ trickle: 8 });
  const c = openWindow(windowMemory({ sessionId: 'old' }), a);
  c.sessions.openLimitMs = 200;
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['load old'], 'a conversation still arriving was given up');
    assert.equal(c.sessions.getActiveSessionId(), 'old');
    assert.equal(errorsIn(c).length, 0, errorsIn(c).join(' | '));
  } finally { c.dispose(); }
});

test('the time limit of an opening the person has moved on from leaves the conversation they are in alone', async () => {
  const a = agent({ hangs: 'slow' });
  const c = openWindow(windowMemory(), a);
  c.sessions.openLimitMs = 100;
  try {
    await c.chat.flow.connect();
    const slow = c.chat.flow.open('slow');
    for (let i = 0; i < 100 && !a.log.includes('load slow'); i++) { await tick(); }
    await c.chat.flow.open('other');
    await slow;
    await new Promise(r => setTimeout(r, 150));
    assert.equal(c.sessions.getActiveSessionId(), 'other', 'the conversation the person moved to was ended');
    await c.chat.sendPrompt('hello');
    assert.deepEqual(a.log.filter(l => l === 'prompt'), ['prompt'], 'its agent was ended');
    assert.match(userTexts(c), /earlier in other[\s\S]*hello/);
  } finally { c.dispose(); }
});

test('a reopen whose agent never answers the pick of its brain is given up too: a new conversation and one line why', async () => {
  const a = agent({ stuckPick: true });
  const c = openWindow(windowMemory({ sessionId: 'old', agent: 'cursor|grok' }), a);
  c.sessions.openLimitMs = 100;
  try {
    const finished = await Promise.race([c.chat.flow.connect().then(() => 'done'), new Promise(r => setTimeout(() => r('still waiting'), 2000))]);
    assert.equal(finished, 'done');
    assert.deepEqual(a.log, ['load old', 'brain cursor|grok (restore)', 'new']);
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    assert.match(errorsIn(c).join(' | '), /could not be reopened: .*did not answer/);
  } finally { c.dispose(); }
});

test('an opening given up after the person moved on does not tell the page that a load ended', async () => {
  const a = agent({ hangs: 'slow' });
  const c = openWindow(windowMemory(), a);
  c.sessions.openLimitMs = 100;
  try {
    await c.chat.flow.connect();
    const slow = c.chat.flow.open('slow');
    for (let i = 0; i < 100 && !a.log.includes('load slow'); i++) { await tick(); }
    await c.chat.flow.open('other');
    const before = c.port.toView.length;
    await slow;
    await tick();
    const after = c.port.toView.slice(before).map(m => m.type);
    // it would end the turn that is running in the conversation shown now
    assert.ok(!after.includes('loadSessionEnd'), after.join(' | '));
  } finally { c.dispose(); }
});

test('a resume that is given up leaves the page showing no session', async () => {
  const a = agent({ load: false, resume: true, hangs: 'slow' });
  const c = openWindow(windowMemory(), a);
  c.sessions.openLimitMs = 100;
  try {
    await c.chat.flow.connect();
    await c.chat.flow.open('slow');
    await tick();
    assert.equal(c.sessions.getActiveSessionId() ?? null, null);
    assert.equal(c.chat.snapshot().session ?? null, null, 'the page still shows the session that was ended');
  } finally { c.dispose(); }
});

test('a resume given up while a newer one is still opening leaves that one alone', async () => {
  let release;
  const held = { id: 'later', gate: new Promise(resolve => { release = resolve; }) };
  const a = agent({ load: false, resume: true, hangs: 'slow', held });
  const c = openWindow(windowMemory(), a);
  c.sessions.openLimitMs = 150;
  try {
    await c.chat.flow.connect();
    const slow = c.chat.flow.open('slow');
    for (let i = 0; i < 100 && !a.log.includes('resume slow'); i++) { await tick(); }
    // longer than the first has left, so that it is given up while this one is still opening
    c.sessions.openLimitMs = 5000;
    const later = c.chat.flow.open('later');
    await slow;
    assert.ok(c.chat.snapshot().loading, 'the page stopped showing that a session is opening');
    release();
    await later;
    assert.equal(c.sessions.getActiveSessionId(), 'later', 'the agent serving the newer opening was ended');
  } finally { c.dispose(); }
});

test('a pick given up with no new conversation to fall back on leaves the page showing no session', async () => {
  const a = agent({ stuckPick: true });
  const c = openWindow(windowMemory({ sessionId: 'old', agent: 'cursor|grok' }), a);
  c.sessions.openLimitMs = 100;
  c.sessions.connectToAgent = async () => { throw new Error('the agent cannot be started'); };
  try {
    await c.chat.flow.connect();
    assert.equal(c.chat.snapshot().session ?? null, null, 'the page still shows the session that was ended');
  } finally { c.dispose(); }
});

test('a load ended by a new conversation does not tell the page that loading ended while the new one is still opening', async () => {
  let release;
  const a = agent({ hangs: 'slow', heldNew: new Promise(resolve => { release = resolve; }) });
  const c = openWindow(windowMemory(), a);
  // the stand-in's ended process does not fail the load it never answered: the time limit does
  c.sessions.openLimitMs = 300;
  try {
    await c.chat.flow.connect();
    const slow = c.chat.flow.open('slow');
    for (let i = 0; i < 100 && !a.log.includes('load slow'); i++) { await tick(); }
    // only the load is to run out here: the new session, held below, has a limit of its own since 28h-bugfixes 1a M8
    c.sessions.openLimitMs = 5_000;
    const started = c.chat.flow.newConversation();
    for (let i = 0; i < 100 && a.log.filter(l => l === 'new').length < 2; i++) { await tick(); }
    await slow;
    await tick();
    assert.ok(c.chat.snapshot().loading, 'the page stopped showing that a session is opening');
    release();
    await started;
    assert.equal(c.chat.snapshot().loading, false);
    assert.equal(c.sessions.getActiveSessionId(), 's2');
    // what the new conversation says reaches the page: nothing is still held back for the load that was ended
    await a.say('s2', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'from the new conversation' } });
    await tick();
    assert.match(userTexts(c), /from the new conversation/);
  } finally { c.dispose(); }
});

/** A promise and the call that settles it. */
function latch() {
  let open;
  const until = new Promise(resolve => { open = resolve; });
  return { until, open };
}

test('a past session that finishes loading after a second was opened does not end the loading of the second', async () => {
  const first = latch();
  const second = latch();
  const a = agent({ gates: { first: first.until, second: second.until } });
  const c = openWindow(windowMemory(), a);
  try {
    await c.chat.flow.connect();
    const opening = c.chat.flow.open('first');
    for (let i = 0; i < 100 && !a.log.includes('load first'); i++) { await tick(); }
    const next = c.chat.flow.open('second');
    for (let i = 0; i < 100 && !a.log.includes('load second'); i++) { await tick(); }
    first.open();
    await opening;
    await tick();
    assert.ok(c.chat.snapshot().loading, 'the page stopped showing that the second is loading');
    second.open();
    await next;
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'second');
    assert.equal(c.chat.snapshot().loading, false);
    assert.match(userTexts(c), /earlier in second/);
    assert.doesNotMatch(userTexts(c), /earlier in first/);
  } finally { c.dispose(); }
});

test('a past session left for a new conversation while the agent was still starting is not opened over it', async () => {
  const start = latch();
  const a = agent({ heldStart: start.until });
  const c = openWindow(windowMemory(), a);
  try {
    await c.chat.flow.connect();
    await c.chat.flow.disconnect();
    const opening = c.chat.flow.open('past');
    await tick();
    const fresh = c.chat.flow.newConversation();
    await tick();
    start.open();
    await Promise.all([opening, fresh]);
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 's2', 'the past session took over the new conversation');
    assert.ok(!a.log.includes('load past'), a.log.join(' | '));
    assert.equal(c.chat.snapshot().loading, false);
    assert.doesNotMatch(userTexts(c), /earlier in past/);
    assert.deepEqual(errorsIn(c), []);
  } finally { c.dispose(); }
});

test('a new conversation asked while the first connect is still starting overtakes a past session asked in between', async () => {
  const start = latch();
  const a = agent({ heldStart: start.until, holdAfter: 0 });
  const c = openWindow(windowMemory(), a);
  try {
    const connecting = c.chat.flow.connect();
    await tick();
    const opening = c.chat.flow.open('past');
    await tick();
    const fresh = c.chat.flow.newConversation();
    await tick();
    start.open();
    await Promise.all([connecting, opening, fresh]);
    await tick();
    assert.ok(!a.log.includes('load past'), a.log.join(' | '));
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    assert.equal(c.chat.snapshot().loading, false);
    assert.deepEqual(errorsIn(c), []);
  } finally { c.dispose(); }
});

test('two openings asked while the agent is starting start one agent program', async () => {
  const start = latch();
  const a = agent({ heldStart: start.until, holdAfter: 0 });
  const c = openWindow(windowMemory(), a);
  try {
    const connecting = c.chat.flow.connect();
    await tick();
    const opening = c.chat.flow.open('past');
    await tick();
    assert.equal(a.starts(), 1, 'a second agent program was started beside the one still starting');
    start.open();
    await Promise.all([connecting, opening]);
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'past');
  } finally { c.dispose(); }
});

test('a start that has hung does not hold back the next try', async () => {
  const start = latch();
  const a = agent({ heldStart: start.until, holdAfter: 0 });
  const c = openWindow(windowMemory(), a);
  c.sessions.startShareMs = 0;
  try {
    c.chat.flow.connect();
    await tick();
    c.chat.flow.open('past');
    await tick();
    assert.equal(a.starts(), 2, 'the next try waited on a start that does not answer');
  } finally { start.open(); c.dispose(); }
});

test('a start that has hung does not hold back a connect asked again either', async () => {
  const start = latch();
  const a = agent({ heldStart: start.until, holdAfter: 0 });
  const c = openWindow(windowMemory(), a);
  c.sessions.startShareMs = 0;
  try {
    c.chat.flow.connect();
    await tick();
    c.chat.flow.newConversation();
    await tick();
    assert.equal(a.starts(), 2, 'the connect asked again waited on a start that does not answer');
  } finally { start.open(); c.dispose(); }
});

test('a connect overtaken by a past session that then fails to open still gives the person its session', async () => {
  const start = latch();
  const a = agent({ heldStart: start.until, holdAfter: 0, gone: true });
  const c = openWindow(windowMemory(), a);
  try {
    const connecting = c.chat.flow.connect();
    await tick();
    const opening = c.chat.flow.open('past');
    await tick();
    start.open();
    await Promise.all([connecting, opening]);
    await tick();
    assert.ok(c.sessions.getActiveSessionId(), 'the chat was left with no session although the connect succeeded');
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

test('a new conversation does not wait on a connect whose agent program it has just ended', async () => {
  const first = latch();
  const a = agent({ firstNew: first.until });
  const c = openWindow(windowMemory(), a);
  try {
    c.chat.flow.connect();
    for (let i = 0; i < 100 && !a.log.includes('new'); i++) { await tick(); }
    await c.chat.flow.open('past');
    const done = await Promise.race([c.chat.flow.newConversation().then(() => 'done'), new Promise(r => setTimeout(() => r('still waiting'), 2000))]);
    assert.equal(done, 'done');
    await tick();
    assert.ok(c.sessions.getActiveSessionId() && c.sessions.getActiveSessionId() !== 'past', String(c.sessions.getActiveSessionId()));
    assert.equal(c.chat.snapshot().loading, false);
  } finally { first.open(); c.dispose(); }
});

test('a connect that fails after a past session was opened leaves that session and its agent alone', async () => {
  let fail;
  const a = agent({ firstNew: new Promise((_, reject) => { fail = reject; }) });
  const c = openWindow(windowMemory(), a);
  try {
    const connecting = c.chat.flow.connect();
    for (let i = 0; i < 100 && !a.log.includes('new'); i++) { await tick(); }
    await c.chat.flow.open('past');
    fail(new Error('no new session'));
    await connecting;
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'past');
    await c.chat.sendPrompt('hello');
    assert.deepEqual(a.log.filter(l => l === 'prompt'), ['prompt'], 'its agent was ended');
  } finally { c.dispose(); }
});

for (const [asked, does, expected] of [
  ['Connect', c => c.chat.flow.connect(), 'old'],
  ['New session', c => c.chat.flow.newConversation(), 's1'],
]) {
  test(`${asked} does not wait for ever on a reopen whose agent start hangs`, async () => {
    const a = agent({ firstStartHangs: true });
    const c = openWindow(windowMemory({ sessionId: 'old' }), a);
    c.sessions.startShareMs = 0;
    c.chat.flow.reopenPatienceMs = 0;
    try {
      c.chat.flow.connect();
      for (let i = 0; i < 100 && a.starts() < 1; i++) { await tick(); }
      const done = await Promise.race([does(c).then(() => 'done'), new Promise(r => setTimeout(() => r('still waiting'), 2000))]);
      assert.equal(done, 'done');
      await tick();
      assert.equal(c.sessions.getActiveSessionId(), expected);
      assert.equal(c.chat.snapshot().loading, false);
      assert.deepEqual(errorsIn(c), []);
    } finally { c.dispose(); }
  });
}

test('what was asked before a stuck reopen was let go does not run over what was asked after', async () => {
  const first = latch();
  const a = agent({ firstStart: first.until });
  const c = openWindow(windowMemory({ sessionId: 'old' }), a);
  try {
    c.chat.flow.connect();
    for (let i = 0; i < 100 && a.starts() < 1; i++) { await tick(); }
    const earlier = c.chat.flow.open('earlier');
    c.sessions.startShareMs = 0;
    c.chat.flow.reopenPatienceMs = 0;
    await c.chat.flow.connect();
    first.open();
    await earlier;
    await tick();
    assert.ok(!a.log.includes('load earlier'), a.log.join(' | '));
    assert.equal(c.sessions.getActiveSessionId(), 'old');
  } finally { c.dispose(); }
});

test('a reopen that has fallen back to a new session is given its time again, not dropped for the time it took to fail', async () => {
  const load = latch();
  const fresh = latch();
  const a = agent({ gone: true, gates: { old: load.until }, firstNew: fresh.until });
  const c = openWindow(windowMemory({ sessionId: 'old' }), a);
  c.chat.flow.reopenPatienceMs = 300;
  try {
    const connecting = c.chat.flow.connect();
    for (let i = 0; i < 100 && !a.log.includes('load old'); i++) { await tick(); }
    await new Promise(r => setTimeout(r, 350));
    load.open();
    for (let i = 0; i < 100 && !a.log.includes('new'); i++) { await tick(); }
    const again = c.chat.flow.connect();
    await tick();
    assert.equal(a.log.filter(l => l === 'load old').length, 1, 'the conversation that had just failed was tried again beside its fallback');
    fresh.open();
    await Promise.all([connecting, again]);
    assert.equal(c.sessions.getActiveSessionId(), 's1');
  } finally { c.dispose(); }
});

test('a memory that cannot be read starts a new conversation and the log says so', async () => {
  const a = agent();
  const c = openWindow({ load: () => { throw new Error('storage is broken'); }, save: () => {} }, a);
  try {
    await c.chat.flow.connect();
    assert.deepEqual(a.log, ['new']);
    assert.ok(c.host.logged.some(l => /storage is broken/.test(l)), c.host.logged.join(' | '));
  } finally { c.dispose(); }
});

test('28h C27-147: a reopen that was given up says nothing when its connect fails later', async () => {
  let fail;
  const a = agent({ gone: true, firstNew: new Promise((_, reject) => { fail = reject; }) });
  const c = openWindow(windowMemory({ sessionId: 'old' }), a);
  try {
    const first = c.chat.flow.connect();
    for (let i = 0; i < 100 && !a.log.includes('new'); i++) { await tick(); }
    c.sessions.startShareMs = 0;
    c.chat.flow.reopenPatienceMs = 0;
    await c.chat.flow.connect();
    const shown = c.sessions.getActiveSessionId();
    fail(new Error('no new session'));
    await first;
    await tick();
    assert.deepEqual(c.host.notifier.told.filter(t => t.startsWith('error')), [], 'the connect that was given up reported its failure');
    assert.equal(c.sessions.getActiveSessionId(), shown);
  } finally { c.dispose(); }
});

test('28h C27-147: a message that waited on a reopen that was given up is not left waiting and not sent elsewhere, and the person is told', async () => {
  const a = agent({ firstStartHangs: true });
  const c = openWindow(windowMemory({ sessionId: 'old' }), a);
  try {
    c.chat.flow.connect();
    for (let i = 0; i < 100 && a.starts() < 1; i++) { await tick(); }
    const sent = c.port.deliver({ type: 'sendPrompt', text: 'meant for the old one' });
    c.sessions.startShareMs = 0;
    c.chat.flow.reopenPatienceMs = 0;
    await c.chat.flow.newConversation();
    const done = await Promise.race([sent.then(() => 'done'), new Promise(r => setTimeout(() => r('still waiting'), 2000))]);
    assert.equal(done, 'done');
    await tick();
    assert.ok(!a.log.includes('prompt'), a.log.join(' | '));
    assert.deepEqual(c.host.notifier.told.filter(t => t.startsWith('error')), ['error: Not sent, because the conversation it was typed in did not open: meant for the old one']);
  } finally { c.dispose(); }
});
