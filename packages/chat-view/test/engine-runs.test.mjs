// 28i round 8, step 8c half B: Agent Control's earlier runs come from the engine's list too, the turn each hire ran in as the engine says it
// (`sessionRuns`), not only from the entries of the conversation the page holds.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
const card = (planId, seat, state, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } });

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
/** The engine's runs: `rows` are [turn, card] pairs, one per hire; the card the engine sends is the hire's own record, not the tool call's. */
const runsOf = (v, rows) => act(async () => { v.port.post({ type: 'sessionRuns', runs: rows.map(([turn, c]) => ({ turn, card: c._meta['jawata/hire'] })) }); });
const summaries = (v) => v.$$('.agents-earlier-run summary').map(s => s.textContent);

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

test('8c B (c): the engine\'s runs are listed as earlier runs, the turn 5 run first and the turn 2 run holding two agents', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await runsOf(v, [[2, card('x', 'dev', 'done')], [2, card('z', 'dev', 'done')], [5, card('y', 'dev', 'done')]]);
    await post(v, card('live', 'pm', 'running'));
    assert.deepEqual(summaries(v), ['task of y · 1 agent · cost not reported', 'task of x · 2 agents · cost not reported'],
      'THE CLAIM: the engine\'s turns are not listed as earlier runs, newest first');
  } finally { v.dispose(); }
});

test('8c B (c): a hire the engine lists in a turn and the entries also name is listed once, in its entries run', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('named', 'dev', 'done'));
    await post(v, said('a later message'));
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await runsOf(v, [[2, card('named', 'dev', 'done')], [2, card('x', 'dev', 'done')]]);
    await post(v, card('live', 'pm', 'running'));
    assert.deepEqual(summaries(v), ['task of named · 1 agent · cost not reported', 'task of x · 1 agent · cost not reported'],
      'THE CLAIM: a hire the entries name is listed twice, or not in its entries run');
  } finally { v.dispose(); }
});

test('8c B (c): with no engine runs the earlier runs are those of the entries, as before', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('old', 'dev', 'done'));
    await post(v, said('a later message'));
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await post(v, card('new', 'dev', 'done'));
    assert.deepEqual(summaries(v), ['task of old · 1 agent · cost not reported'], 'CONTROL: the earlier run of the entries changed');
  } finally { v.dispose(); }
});

test('8c B (c): with 12 runs from the engine only 10 are listed and the more... button is drawn', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await runsOf(v, Array.from({ length: 12 }, (_, k) => [k + 1, card('r' + (k + 1), 'dev', 'done')]));
    await post(v, card('live', 'pm', 'running'));
    assert.equal(summaries(v).length, 10, 'THE CLAIM: the earlier runs are not capped at 10');
    assert.ok(v.$('.agents-earlier-more'), 'THE CLAIM: the more... button is not drawn');
  } finally { v.dispose(); }
});
