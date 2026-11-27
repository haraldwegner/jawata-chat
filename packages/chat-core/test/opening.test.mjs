// While the agent starts and its session opens, the page is told it is loading, so it shows no "No agent is connected" with a Connect button
// (his words, 2026-11-17: the connect screen should "only be there when there is no connection").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';
import { chatOn } from './play.mjs';

const typesOf = (c) => c.port.toView.map(m => m.type);

test('connecting: the page is told the agent is opening before the session exists, and that it is over once the session is open', async () => {
  const c = chatOn('R1');
  try {
    await c.sessions.connectToAgent('agent');
    const types = typesOf(c);
    const start = types.indexOf('loadSessionStart');
    const state = types.indexOf('state');
    const end = types.lastIndexOf('loadSessionEnd');
    assert.ok(start >= 0, `the page was told the agent is opening: ${types.join(',')}`);
    assert.ok(state > start, `before the session is announced: ${types.join(',')}`);
    assert.ok(end > state, `and told it is over after: ${types.join(',')}`);
    assert.equal(c.port.toView[end].ok, true);
    assert.equal(c.chat.snapshot().loading, false, 'the page is not left loading');
  } finally { c.dispose(); }
});

test('connecting twice: the second, which finds the session open, tells the page nothing of an opening', async () => {
  const c = chatOn('R1');
  try {
    await c.sessions.connectToAgent('agent');
    const before = typesOf(c).filter(t => t === 'loadSessionStart').length;
    await c.sessions.connectToAgent('agent');
    assert.equal(typesOf(c).filter(t => t === 'loadSessionStart').length, before);
  } finally { c.dispose(); }
});

test('an opening that fails ends the loading too, with ok false, so the connect screen comes back', async () => {
  // an agent that ends before it answers anything: the start fails, before any session exists
  const c = chatWith((_input, output) => { void output.getWriter().close(); });
  try {
    await assert.rejects(() => c.sessions.connectToAgent('agent'));
    const types = typesOf(c);
    assert.ok(types.includes('loadSessionStart'), types.join(','));
    const end = c.port.toView.findLast(m => m.type === 'loadSessionEnd');
    assert.ok(end, `the page was told the opening is over: ${types.join(',')}`);
    assert.equal(end.ok, false);
    assert.equal(c.chat.snapshot().loading, false);
  } finally { c.dispose(); }
});

// 28h C27-145: the session of a connect that a newer opening overtook is kept until that newer opening has arrived. An older opening that
// fails meanwhile must not throw it away.
test('28h C27-145: the session kept from an overtaken connect is still there when the newest opening fails after an older one did', async () => {
  const latch = () => { let open; let fail; const until = new Promise((resolve, reject) => { open = resolve; fail = reject; }); return { until, open, fail }; };
  const fresh = latch();
  const loads = { p1: latch(), p2: latch() };
  const asked = [];
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'slow', version: '1' } }; },
      async newSession() { asked.push('new'); await fresh.until; return { sessionId: 'kept' }; },
      async loadSession({ sessionId }) { asked.push(sessionId); await loads[sessionId].until; return {}; },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* nothing runs */ },
    }), ndJsonStream(output, input));
  };
  const reached = async (what) => { for (let i = 0; i < 100 && !asked.includes(what); i++) { await new Promise(r => setTimeout(r, 20)); } };
  const c = chatWith(run);
  try {
    const connecting = c.sessions.connectToAgent('agent');
    await reached('new');
    const first = assert.rejects(c.sessions.open('agent', 'p1'));
    await reached('p1');
    fresh.open();
    await connecting;
    const second = assert.rejects(c.sessions.open('agent', 'p2'));
    await reached('p2');
    loads.p1.fail(new Error('p1 cannot be loaded'));
    await first;
    loads.p2.fail(new Error('p2 cannot be loaded'));
    await second;
    assert.equal(c.sessions.getActiveSessionId(), 'kept');
  } finally { c.dispose(); }
});

test('28h C27-145: an overtaken connect that answers after the newer one has arrived is not kept, so a later failure does not bring it up', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let asked = 0;
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'slow', version: '1' } }; },
      async newSession() { const n = ++asked; if (n === 1) { await gate; } return { sessionId: `s${n}` }; },
      async loadSession() { throw new Error('that conversation cannot be loaded'); },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* nothing runs */ },
    }), ndJsonStream(output, input));
  };
  const c = chatWith(run);
  try {
    const older = c.sessions.connectToAgent('agent');
    for (let i = 0; i < 100 && asked < 1; i++) { await new Promise(r => setTimeout(r, 20)); }
    c.sessions.startShareMs = 0;
    await c.sessions.connectToAgent('agent');
    assert.equal(c.sessions.getActiveSessionId(), 's2');
    release();
    await older;
    await assert.rejects(c.sessions.open('agent', 'past'));
    assert.equal(c.sessions.getActiveSessionId(), null, 'a session the person never saw was brought up');
  } finally { c.dispose(); }
});
