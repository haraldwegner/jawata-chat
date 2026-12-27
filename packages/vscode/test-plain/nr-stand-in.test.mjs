// The stand-in agent of the window test (p2/nr-stand-in-agent.mjs): no vscode host. The script is started as a child process
// and spoken to with the SDK's client connection over its stdin and stdout; each test ends the child.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable, Writable } from 'node:stream';

const here = path.dirname(fileURLToPath(import.meta.url));
const AGENT = path.resolve(here, '..', 'p2', 'nr-stand-in-agent.mjs');
const SDK_URL = import.meta.resolve('@agentclientprotocol/sdk');
const { ClientSideConnection, ndJsonStream } = await import(SDK_URL);

/** Starts the stand-in with the given env variables and connects the SDK client to it; returns the parts a test uses. */
async function start(env = {}) {
  const child = spawn(process.execPath, [AGENT], {
    env: { ...process.env, NR_SDK_URL: SDK_URL, ...env },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const updates = [];
  const client = {
    async sessionUpdate(params) { updates.push(params); },
    async requestPermission() { return { outcome: { outcome: 'cancelled' } }; },
  };
  const conn = new ClientSideConnection(() => client,
    ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
  return { child, conn, updates };
}

/** Ends the stand-in child process. */
function end(child) {
  child.kill();
}

/** The keys the chat strips from a team row before it compares two answers (chat-core/src/chat-controller.ts line 508). */
function stripped(team) {
  const rows = team.running.map(row => {
    const copy = JSON.parse(JSON.stringify(row));
    delete copy.elapsedMs;
    if (copy.facts) {
      delete copy.facts.sinceSeconds;
      delete copy.facts.currentCallSeconds;
    }
    return copy;
  });
  return JSON.stringify(rows);
}

test('initialize and newSession answer the capabilities and a session id', async () => {
  const { child, conn } = await start();
  try {
    const init = await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    assert.equal(init.agentCapabilities.loadSession, true);
    const session = await conn.newSession({ cwd: '/tmp', mcpServers: [] });
    assert.equal(typeof session.sessionId, 'string');
  } finally {
    end(child);
  }
});

test('loadSession of the long conversation replays six turns, each a question and an answer, before it answers', async () => {
  const { child, conn, updates } = await start({ NR_TURNS: '6' });
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    await conn.loadSession({ sessionId: 'nr-long', cwd: '/tmp', mcpServers: [] });
    assert.equal(updates.length, 12);
    for (let i = 0; i < 6; i++) {
      const question = updates[2 * i].update;
      const answer = updates[2 * i + 1].update;
      assert.equal(question.sessionUpdate, 'user_message_chunk');
      assert.ok(question.content.text.startsWith(`Question ${i}:`));
      assert.ok(question.content.text.length >= 150);
      assert.equal(answer.sessionUpdate, 'agent_message_chunk');
      assert.ok(answer.content.text.startsWith(`Answer ${i}:`));
      assert.ok(answer.content.text.length >= 500);
      assert.ok(answer.content.text.includes('```'));
    }
    const list = await conn.listSessions({});
    assert.equal(list.sessions.length, 1);
    assert.equal(list.sessions[0].sessionId, 'nr-long');
  } finally {
    end(child);
  }
});

test('the team answer gives the running rows in the shape the chat draws', async () => {
  const { child, conn } = await start({ NR_HIRES: '12' });
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    const team = await conn.extMethod('_jawata/hire/team', {});
    assert.equal(team.running.length, 12);
    assert.deepEqual(team.ended, []);
    const ids = new Set();
    for (const row of team.running) {
      assert.ok(typeof row.planId === 'string' && row.planId.length > 0);
      ids.add(row.planId);
      assert.ok(typeof row.name === 'string' && row.name.length > 0);
      assert.equal(row.seat, 'developer');
      assert.equal(typeof row.task, 'string');
      assert.equal(typeof row.brain, 'string');
      assert.equal(typeof row.model, 'string');
      assert.equal(row.parentPlanId, '');
      assert.equal(typeof row.elapsedMs, 'number');
      assert.equal(row.facts.state, 'working');
      assert.equal(typeof row.facts.sinceSeconds, 'number');
      assert.equal(typeof row.facts.currentCall, 'string');
      assert.equal(typeof row.facts.currentCallSeconds, 'number');
      assert.equal(typeof row.facts.lastSaid, 'string');
      assert.equal(typeof row.facts.lastSaidSeconds, 'number');
      assert.ok(Array.isArray(row.facts.calls));
      assert.ok(Array.isArray(row.facts.answers));
    }
    assert.equal(ids.size, 12);
  } finally {
    end(child);
  }
});

test('in mode changing two team answers differ in a field the chat compares', async () => {
  const { child, conn } = await start({ NR_HIRES: '3', NR_TEAM_MODE: 'changing' });
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    const first = await conn.extMethod('_jawata/hire/team', {});
    const second = await conn.extMethod('_jawata/hire/team', {});
    assert.notEqual(stripped(first), stripped(second));
  } finally {
    end(child);
  }
});

test('in mode seconds-only two team answers are equal once the stripped keys are removed', async () => {
  const { child, conn } = await start({ NR_HIRES: '3', NR_TEAM_MODE: 'seconds-only' });
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    const first = await conn.extMethod('_jawata/hire/team', {});
    const second = await conn.extMethod('_jawata/hire/team', {});
    assert.equal(stripped(first), stripped(second));
    assert.notEqual(first.running[0].elapsedMs, second.running[0].elapsedMs);
    assert.notEqual(first.running[0].facts.sinceSeconds, second.running[0].facts.sinceSeconds);
    assert.notEqual(first.running[0].facts.currentCallSeconds, second.running[0].facts.currentCallSeconds);
  } finally {
    end(child);
  }
});

test('an unknown extension method answers a JSON-RPC error with code -32601', async () => {
  const { child, conn } = await start();
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    await assert.rejects(conn.extMethod('jawata/not/a/method', {}), err => {
      assert.equal(err.code, -32601);
      return true;
    });
  } finally {
    end(child);
  }
});

test('a prompt answers one agent message chunk and the stop reason end_turn', async () => {
  const { child, conn, updates } = await start();
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    const session = await conn.newSession({ cwd: '/tmp', mcpServers: [] });
    const answer = await conn.prompt({ sessionId: session.sessionId, prompt: [{ type: 'text', text: 'hi' }] });
    assert.equal(answer.stopReason, 'end_turn');
    const chunks = updates.filter(u => u.update.sessionUpdate === 'agent_message_chunk');
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].update.content.text, 'ok');
  } finally {
    end(child);
  }
});

test('with twelve turns loadSession sends 25 updates, one of them a tool_call for turn 10', async () => {
  const { child, conn, updates } = await start({ NR_TURNS: '12' });
  try {
    await conn.initialize({ protocolVersion: 1, clientCapabilities: {} });
    await conn.loadSession({ sessionId: 'nr-long', cwd: '/tmp', mcpServers: [] });
    assert.equal(updates.length, 25);
    const toolCalls = updates.filter(u => u.update.sessionUpdate === 'tool_call');
    assert.equal(toolCalls.length, 1);
  } finally {
    end(child);
  }
});
