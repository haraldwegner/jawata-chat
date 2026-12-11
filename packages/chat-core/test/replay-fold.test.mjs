// The controller's replay path (28i C15-9): a loaded session's replayed updates reach the page as ONE snapshot at the load's end, the
// state they make is the batch fold of the same messages, and the cost of the replay grows with the history's length, not its square.
// replay-cost.test.mjs measures reduceAll alone; these tests drive the controller, so a fold written one message at a time in
// ChatController#endReplay is caught here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replayAgent, readSession } from '@jawata/acp-contract';
import { initialViewState, reduce, reduceAll } from '../dist/view-state.js';
import { chatWith } from '../dist/test-support.js';
import { sessionFile } from './play.mjs';

const RECORD = 'R6';
const lines = readSession(sessionFile(RECORD));
const loadedId = lines.find(l => l.msg.method === 'session/load').msg.params.sessionId;
const isLoadedUpdate = (l) => l.dir === 'recv' && l.msg.method === 'session/update' && l.msg.params.sessionId === loadedId;

/** The recorded session with the loaded session's updates repeated `copies` times, in place: a longer history to replay. */
const sessionWith = (copies) => lines.flatMap(l => (isLoadedUpdate(l) ? Array(copies).fill(l) : [l]));

/** The messages the controller folds for the replay: the loaded session's updates, in order, as the page's message shape. */
const replayedOf = (session) => session.filter(isLoadedUpdate).map(l => ({ type: 'sessionUpdate', sessionId: loadedId, update: l.msg.params.update }));

/** Open the loaded session on a chat whose agent replays `session`; what the page was told, and the state, when the load has ended. */
async function loadWith(session) {
  const c = chatWith((input, output) => replayAgent(session, output, input));
  try {
    await c.sessions.listSessions('agent');
    const started = performance.now();
    await c.port.deliver({ type: 'openSession', sessionId: loadedId });
    for (let i = 0; i < 200000 && !c.port.toView.some(m => m.type === 'loadSessionEnd'); i++) { await new Promise(r => setImmediate(r)); }
    const elapsed = performance.now() - started;
    return { messages: c.port.toView.slice(), state: c.chat.snapshot(), elapsed };
  } finally { c.dispose(); }
}

test('the replay of a loaded session reaches the page as one snapshot, at the load end, and nothing about its updates before it', async () => {
  const { messages } = await loadWith(sessionWith(1));
  const start = messages.map(m => m.type).lastIndexOf('loadSessionStart');
  const end = messages.findIndex(m => m.type === 'loadSessionEnd');
  assert.ok(start >= 0 && end > start, 'the load starts and ends');
  assert.deepEqual(messages.slice(start + 1, end).map(m => m.type), ['snapshot'], 'what the page was told while the session replayed');
  assert.equal(messages.some(m => m.type === 'sessionUpdate' && m.sessionId === loadedId), false, 'no update of the replay is posted one by one');
  assert.equal(messages.filter(m => m.type === 'snapshot').length, 1, 'one snapshot for the whole replay');
});

test('the state the snapshot carries is the batch fold of the replayed messages', async () => {
  const session = sessionWith(1);
  const { state } = await loadWith(session);
  // the load's end closes the replayed turn in the page's own fold, so the expected state takes that step too
  const loadEnd = { type: 'loadSessionEnd', ok: true };
  const batch = reduce(reduceAll(initialViewState(), replayedOf(session)), loadEnd);
  assert.ok(batch.entries.some(e => e.kind === 'turn'), 'the replay holds turns');
  assert.deepEqual(JSON.parse(JSON.stringify(state.entries)), JSON.parse(JSON.stringify(batch.entries)), 'the controller holds the batch fold');
  // the one-by-one fold gives the same state, so the test above cannot tell the two apart: this one checks the messages
  // fold to the same thing message by message as well (the batch is not a different reading of the replay)
  const one = reduce(replayedOf(session).reduce(reduce, initialViewState()), loadEnd);
  assert.deepEqual(JSON.parse(JSON.stringify(one.entries)), JSON.parse(JSON.stringify(batch.entries)));
});

/** A recorded session with `n` tool calls (each a pending call and its completion) in the load's replay, in place before the loaded updates. */
function sessionWithToolCalls(n) {
  const first = lines.findIndex(isLoadedUpdate);
  const calls = [];
  for (let i = 0; i < n; i++) {
    calls.push({ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { sessionId: loadedId, update: { sessionUpdate: 'tool_call', toolCallId: `t${i}`, title: 'Read', status: 'pending', kind: 'read' } } } });
    calls.push({ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { sessionId: loadedId, update: { sessionUpdate: 'tool_call_update', toolCallId: `t${i}`, status: 'completed' } } } });
  }
  return [...lines.slice(0, first), ...calls, ...lines.slice(first)];
}

test('the replay of four times the tool calls costs about four times as much, not sixteen', async () => {
  // A tool call grows the answer's parts, so a fold one message at a time copies them for every message: measured, the batch fold
  // gave 3.4 times the time for four times the calls (824 ms, 2823 ms) and the one-by-one fold 8.2 and 9.8 times (1218 ms, 10031 ms;
  // 969 ms, 9472 ms). The ceiling of six sits between the two; best of two loads each damps the noise.
  const best = async (n) => { let t = Infinity; for (let i = 0; i < 2; i++) { t = Math.min(t, (await loadWith(sessionWithToolCalls(n))).elapsed); } return t; };
  const small = await best(8000);
  const large = await best(32000);
  assert.ok(large < 6 * small, `four times the tool calls took ${(large / small).toFixed(1)} times the time (${small.toFixed(0)} ms, ${large.toFixed(0)} ms)`);
});
