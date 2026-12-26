// 28i round 9, ARCH-4 (architect P1): the Agent Control rows are held by the model. A run that moves hires that are already held to new turns must
// show on the page; a change of a hire must show too. Helpers copied from engine-runs.test.mjs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
const card = (planId, seat, state, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } });

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
/** The engine's runs: `rows` are [turn, card] pairs; the card the engine sends is the hire's own record, not the tool call's. */
const runsOf = (v, rows) => act(async () => { v.port.post({ type: 'sessionRuns', runs: rows.map(([turn, c]) => ({ turn, card: c._meta['jawata/hire'] })) }); });
const summaries = (v) => v.$$('.agents-earlier-run summary').map(s => s.textContent);

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

test('(b1) a run that only moves held hires to new turns shows the new grouping: the turn 5 run first, the two turn 2 hires as one run before it moved', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('live', 'pm', 'running'));
    await runsOf(v, [[2, card('x', 'dev', 'done')], [2, card('z', 'dev', 'done')]]);
    assert.deepEqual(summaries(v), ['task of x · 2 agents · cost not reported'], 'CONTROL: the two hires of one turn are not one run');
    await runsOf(v, [[2, card('x', 'dev', 'done')], [5, card('z', 'dev', 'done')]]);
    assert.deepEqual(summaries(v), ['task of z · 1 agent · cost not reported', 'task of x · 1 agent · cost not reported'],
      'THE DEFECT: the page keeps the rows of the first run; the moved hires are not grouped by their new turns');
  } finally { v.dispose(); }
});

test('(b2) a hire that changes state shows its new state on the panel', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('dev', 'dev', 'done'));
    await post(v, card('dev', 'dev', 'failed'));
    assert.match(v.$('.hire[data-plan-id="dev"] .hire-state').textContent, /failed/, 'THE CLAIM: the panel still shows the old state of the hire');
  } finally { v.dispose(); }
});
