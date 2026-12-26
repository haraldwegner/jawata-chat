// 28i round 9, ARCH-4 (architect P1): the Agent Control rows are derived in the core, in the reducer, and held as a slice of the view state.
// The view only draws them. These tests run without React: they fold messages into the state and read `agentRows`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialViewState, reduce, reduceAll } from '../dist/view-state.js';
import { agentRows } from '../dist/agent-rows.js';

const hire = (planId, state, extra = {}) => ({ planId, seat: 'dev', seatCommand: '/dev', task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra });
const hireChanged = (h) => ({ type: 'hireChanged', hire: h });
/** The engine's runs: `rows` are [turn, hire] pairs; the card is the hire's own record, as the engine sends it. */
const runsOf = (rows) => ({ type: 'sessionRuns', runs: rows.map(([turn, h]) => ({ turn, card: h })) });

// (a1) a change of a hire gives a new rows object holding the change; a run that moves held hires to new turns derives the runs again
test('(a1) hireChanged gives a new agentRows that holds the changed hire, and sessionRuns that only moves held hires to new turns groups them again', () => {
  const start = initialViewState();
  const changed = reduce(start, hireChanged(hire('x', 'done')));
  assert.notEqual(changed.agentRows, start.agentRows, 'THE CLAIM: a changed hire did not derive new rows');
  assert.ok(JSON.stringify(changed.agentRows).includes('"x"'), 'THE CLAIM: the new rows do not hold the changed hire');

  const x = hire('x', 'done');
  const z = hire('z', 'done');
  // both hires at turn 2: one run of two agents
  const sameTurn = reduce(reduce(initialViewState(), hireChanged(x)), runsOf([[2, x], [2, z]]));
  assert.equal(sameTurn.agentRows.runs.length, 1, 'THE CLAIM: two hires of one turn are not one run');
  assert.equal(sameTurn.agentRows.runs[0].hires.length, 2);

  // every hire is held already and only the turns change: the rows must be derived again
  const moved = reduce(sameTurn, runsOf([[2, x], [5, z]]));
  assert.notEqual(moved.agentRows, sameTurn.agentRows, 'THE CLAIM: moved turns did not derive new rows');
  assert.deepEqual(moved.agentRows.runs.map(r => r.task), ['task of z', 'task of x'], 'THE CLAIM: the turn 5 run is not first');
  assert.deepEqual(moved.agentRows.runs.map(r => r.hires.length), [1, 1]);
});

// (a2) a message that changes none of hires, entries or runTurns keeps the very same rows object
test('(a2) draft and inputHistory messages leave agentRows the very same object', () => {
  const s = reduce(initialViewState(), hireChanged(hire('x', 'done')));
  assert.ok(typeof s.agentRows === 'object' && s.agentRows !== null, 'THE CLAIM: agentRows is not an object');
  const afterDraft = reduce(s, { type: 'draft', text: 'hello' });
  assert.equal(afterDraft.agentRows, s.agentRows, 'THE CLAIM: a draft derived the rows again');
  const afterHistory = reduce(s, { type: 'inputHistory', entries: ['one'] });
  assert.equal(afterHistory.agentRows, s.agentRows, 'THE CLAIM: an input history derived the rows again');
  // a sessionRuns that repeats the turns it holds is not required to keep the object: runTurns is a new object there, and the rows derive again
});

// (a3) folding a batch gives the same rows as folding the messages one by one; a batch of drafts keeps the object
test('(a3) reduceAll ends with the rows that one-by-one reduce ends with, and a batch of drafts keeps the same rows object', () => {
  assert.ok(typeof initialViewState().agentRows === 'object' && initialViewState().agentRows !== null, 'THE CLAIM: agentRows is not an object');
  const x = hire('x', 'done');
  const z = hire('z', 'done');
  const messages = [hireChanged(x), runsOf([[2, x], [2, z]]), hireChanged(hire('p', 'running')), { type: 'draft', text: 'x' }];
  const folded = messages.reduce(reduce, initialViewState());
  const batch = reduceAll(initialViewState(), messages);
  assert.deepEqual(batch.agentRows, folded.agentRows, 'THE CLAIM: the batch and the fold end with different rows');
  const start = reduce(initialViewState(), hireChanged(x));
  const drafts = reduceAll(start, [{ type: 'draft', text: 'a' }, { type: 'draft', text: 'b' }]);
  assert.equal(drafts.agentRows, start.agentRows, 'THE CLAIM: a batch of drafts derived the rows again');
});

// (a4) the rows are plain data: no Map and no Set, so the state can be posted to the page as a message
test('(a4) the empty rows hold empty lists and records, and the rows survive a JSON round trip after hires of every kind', () => {
  const empty = initialViewState().agentRows;
  assert.deepEqual(empty.neverStarted, []);
  assert.deepEqual(empty.earlier, {});
  assert.deepEqual(empty.checks, {});
  let s = reduce(initialViewState(), hireChanged(hire('pm', 'running')));
  s = reduce(s, hireChanged(hire('dev', 'done', { parentPlanId: 'pm' })));
  s = reduce(s, hireChanged(hire('qa', 'failed', { parentPlanId: 'pm' })));
  s = reduce(s, runsOf([[3, hire('old', 'done')]]));
  assert.deepEqual(JSON.parse(JSON.stringify(s.agentRows)), s.agentRows, 'THE CLAIM: the rows do not survive a JSON round trip (a Map or a Set)');
});

// (a5) the rows of a working lead, two finished hires and an earlier run equal what the view derived before the move
test('(a5) the rows of a working pm, two finished hires and an earlier run are the rows the view derived before the move', () => {
  let s = reduce(initialViewState(), hireChanged(hire('pm', 'running')));
  s = reduce(s, hireChanged(hire('dev', 'done', { parentPlanId: 'pm' })));
  s = reduce(s, hireChanged(hire('qa', 'done', { parentPlanId: 'pm' })));
  s = reduce(s, runsOf([[1, hire('old', 'done')]]));
  // the turns that name the hires: the earlier message hired `old`, the latest message hired `pm` (the latest team is pm, dev and qa)
  const call = (planId) => ({ kind: 'turn', turn: { ended: true, parts: [{ kind: 'tool', tool: { planId } }] } });
  const withTurns = { ...s, entries: [{ kind: 'user', text: 'first ask' }, call('old'), { kind: 'user', text: 'second ask' }, call('pm')] };
  const rows = agentRows(withTurns);
  assert.deepEqual(rows.rows.map(r => r.hire.planId), ['pm'], 'THE CLAIM: Hires does not show the working pm alone');
  assert.deepEqual(rows.done.map(g => [g.leadId, g.hires.map(h => h.planId)]), [['pm', ['dev', 'qa']]], 'THE CLAIM: Done does not list the two finished hires under the pm');
  assert.ok(Array.isArray(rows.done[0].byOutcome), 'THE CLAIM: byOutcome is not an array');
  assert.deepEqual(rows.runs.map(r => [r.task, r.hires.map(h => h.planId)]), [['task of old', ['old']]], 'THE CLAIM: the earlier run is missing');
});
