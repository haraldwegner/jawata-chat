// The paged replay on the core's side (contract 21): a loaded conversation tells the page how many turns are older and what the runs of
// its hires are; an ask for an older page fetches the entries of that page, which the page then prepends. The first tests fold messages
// into the view state; the rest run a fake agent that pages its conversation over the SDK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';
import { initialViewState, reduce } from '../dist/view-state.js';

const userText = (t) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: t } });
const agentText = (t) => ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } });
const card = (planId, task) => ({ planId, seat: 'developer', brain: 'b', model: 'm', state: 'running', elapsedMs: 1, tokens: 0, task });
const hireCall = (toolCallId, c) => ({ sessionUpdate: 'tool_call', toolCallId, title: 'hire', status: 'pending', _meta: { 'jawata/hire': c } });
const settle = () => new Promise(r => setTimeout(r, 50));

// ---- the view state ----

test('the three fields start at 0, false and {}, and a load or a clear takes them back to those', () => {
  const start = initialViewState();
  assert.equal(start.earlierTurns, 0);
  assert.equal(start.olderAsking, false);
  assert.deepEqual(start.runTurns, {});
  const dirty = { ...start, earlierTurns: 5, olderAsking: true, runTurns: { P1: 3 } };
  for (const message of [{ type: 'loadSessionStart' }, { type: 'clearChat' }]) {
    const after = reduce(dirty, message);
    assert.equal(after.earlierTurns, 0, `${message.type} resets the count`);
    assert.equal(after.olderAsking, false, `${message.type} closes an ask`);
    assert.deepEqual(after.runTurns, {}, `${message.type} forgets the runs`);
  }
});

test('earlierTurns sets the count of the turns older than the first one held', () => {
  const after = reduce(initialViewState(), { type: 'earlierTurns', count: 25 });
  assert.equal(after.earlierTurns, 25);
});

test('olderAsking then olderPage ends the ask and keeps the count the page says', () => {
  const asking = reduce(reduce(initialViewState(), { type: 'earlierTurns', count: 25 }), { type: 'olderAsking' });
  assert.equal(asking.olderAsking, true);
  const done = reduce(asking, { type: 'olderPage', updates: [], earlierTurns: 20 });
  assert.equal(done.olderAsking, false);
  assert.equal(done.earlierTurns, 20);
});

test('an olderPage of two turns lands before the held entries, oldest first, and the held entries are the same objects', () => {
  const held = reduce(initialViewState(), { type: 'sessionUpdate', update: userText('held'), sessionId: 's1' });
  const heldEntry = held.entries[0];
  const page = {
    type: 'olderPage',
    updates: [userText('old 1'), agentText('answer 1'), userText('old 2'), agentText('answer 2')],
    earlierTurns: 0,
  };
  const after = reduce(held, page);
  assert.equal(after.entries.length, 5);
  const before = after.entries.slice(0, 4).map(e => (e.kind === 'user' ? e.text : e.turn.parts[0].text));
  assert.deepEqual(before, ['old 1', 'answer 1', 'old 2', 'answer 2']);
  assert.equal(after.entries[4], heldEntry, 'the held entry is the same object');
});

test('a hire of an olderPage that is held keeps the held card, and a hire only in the page is added', () => {
  let held = reduce(initialViewState(), { type: 'sessionUpdate', update: hireCall('t1', card('P1', 'held task')), sessionId: 's1' });
  const page = {
    type: 'olderPage',
    updates: [hireCall('t2', card('P1', 'page task')), hireCall('t3', card('P2', 'page only'))],
    earlierTurns: 0,
  };
  const after = reduce(held, page);
  assert.deepEqual(after.hires.map(h => [h.planId, h.task]), [['P1', 'held task'], ['P2', 'page only']]);
});

test('sessionRuns adds a hire not held, records each turn under its planId, and leaves a held hire\'s card unchanged', () => {
  const held = reduce(initialViewState(), { type: 'sessionUpdate', update: hireCall('t1', card('P1', 'held task')), sessionId: 's1' });
  const after = reduce(held, {
    type: 'sessionRuns',
    runs: [{ turn: 3, card: card('P2', 'run task') }, { turn: 4, card: card('P1', 'other task') }],
  });
  assert.deepEqual(after.hires.map(h => [h.planId, h.task]), [['P1', 'held task'], ['P2', 'run task']]);
  assert.deepEqual(after.runTurns, { P2: 3, P1: 4 });
});

// ---- the fake agent that pages its conversation ----

/**
 * A fake agent. `replay` is what its load answer says in `_meta["jawata/replay"]` (absent when undefined); `older` is what it answers to
 * `_jawata/session/older`; `runs` is what it answers to `_jawata/session/runs`. `gate`, when given, holds the older answer until it resolves;
 * `olderFails` makes that many older requests fail. Every extension request is logged in `asked`.
 */
function pagingAgent({ replay, older, runs = [], gate, olderFails = 0 } = {}) {
  const asked = [];
  let failures = olderFails;
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'p', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async loadSession() { return replay === undefined ? {} : { _meta: { 'jawata/replay': replay } }; },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* not used */ },
      async extMethod(method, params) {
        asked.push([method, params]);
        if (method === '_jawata/session/runs') { return { runs, total: runs.length }; }
        if (method === '_jawata/session/older') {
          if (gate) { await gate; }
          if (failures > 0) { failures -= 1; throw new Error('the older page could not be read'); }
          return older;
        }
        return {};
      },
    }), ndJsonStream(output, input));
  };
  return { run, asked };
}

const replayOfPage = { total: 45, first: 26, last: 45, page: 20, earlier: true, cursor: 'c1' };
const olderPage = {
  turns: [
    { turn: 24, entries: [userText('a'), agentText('b')] },
    { turn: 25, entries: [userText('c')] },
  ],
  first: 24,
  earlier: true,
  cursor: 'c2',
};
const runRow = { turn: 26, card: card('P1', 'the run') };

test('a load whose replay meta says earlier is true tells the page 25 earlier turns and the runs of the agent', async () => {
  const agent = pagingAgent({ replay: replayOfPage, runs: [runRow] });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    assert.deepEqual(c.port.toView.filter(m => m.type === 'earlierTurns'), [{ type: 'earlierTurns', count: 25 }]);
    assert.deepEqual(c.port.toView.filter(m => m.type === 'sessionRuns'), [{ type: 'sessionRuns', runs: [runRow] }]);
  } finally { c.dispose(); }
});

test('a load whose replay meta says earlier is false tells the page 0 earlier turns', async () => {
  const agent = pagingAgent({ replay: { ...replayOfPage, first: 1, earlier: false, cursor: undefined } });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    assert.deepEqual(c.port.toView.filter(m => m.type === 'earlierTurns'), [{ type: 'earlierTurns', count: 0 }]);
  } finally { c.dispose(); }
});

test('one askOlder sends exactly one older request with the cursor, then the page\'s entries oldest turn first, with earlierTurns first-1', async () => {
  const agent = pagingAgent({ replay: replayOfPage, older: olderPage });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    const requests = agent.asked.filter(([m]) => m === '_jawata/session/older');
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0][1], { sessionId: 'old-1', before: 'c1' });
    assert.deepEqual(c.port.toView.map(m => m.type), ['olderAsking', 'olderPage']);
    const page = c.port.toView[1];
    assert.deepEqual(page.updates, [userText('a'), agentText('b'), userText('c')]);
    assert.equal(page.earlierTurns, 23, 'first 24, so 23 turns are older');
  } finally { c.dispose(); }
});

test('a second askOlder sent while the first is unanswered sends no second request', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const agent = pagingAgent({ replay: replayOfPage, older: olderPage, gate });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    const first = c.port.deliver({ type: 'askOlder' });
    await settle();
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    assert.equal(agent.asked.filter(([m]) => m === '_jawata/session/older').length, 1, 'only the first ask went out');
    release();
    await first;
  } finally { c.dispose(); }
});

test('when the older page says earlier is false, a further askOlder sends no request', async () => {
  const agent = pagingAgent({ replay: replayOfPage, older: { turns: [{ turn: 21, entries: [userText('first')] }], first: 21, earlier: false } });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    assert.equal(agent.asked.filter(([m]) => m === '_jawata/session/older').length, 1);
  } finally { c.dispose(); }
});

test('when the older request fails, the page is told an olderPage with no updates and the count it had, and the next askOlder asks again', async () => {
  const agent = pagingAgent({ replay: replayOfPage, older: olderPage, olderFails: 1 });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    const failed = c.port.toView.filter(m => m.type === 'olderPage');
    assert.deepEqual(failed, [{ type: 'olderPage', updates: [], earlierTurns: 25 }]);
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    assert.equal(agent.asked.filter(([m]) => m === '_jawata/session/older').length, 2, 'the next ask went out again');
    assert.equal(c.port.toView.filter(m => m.type === 'olderPage')[0].updates.length, 3);
  } finally { c.dispose(); }
});

test('a conversation opened without the replay meta is told 0 earlier turns, and askOlder sends no request', async () => {
  const agent = pagingAgent({ replay: undefined });
  const c = chatWith(agent.run);
  try {
    await c.sessions.open('agent', 'old-1');
    await settle();
    assert.deepEqual(c.port.toView.filter(m => m.type === 'earlierTurns'), [{ type: 'earlierTurns', count: 0 }]);
    await c.port.deliver({ type: 'askOlder' });
    await settle();
    assert.equal(agent.asked.filter(([m]) => m === '_jawata/session/older').length, 0);
  } finally { c.dispose(); }
});
