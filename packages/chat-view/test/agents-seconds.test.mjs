// 28i R1.2 round 8, 8d (instruction 1): what the card's own clock does today. A working hire's line counts each second on the page's
// own clock while no new state arrives, and new facts set the figure at once. These tests describe behaviour that already exists.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';

after(closeDom);

const card = (planId, seat, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 10, ...extra } } });
const team = (v, running) => act(async () => { v.port.post({ type: 'teamTruth', running }); });
const row = (planId, name, seat, facts, extra = {}) => ({ planId, name, seat, task: 'task of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
  elapsedMs: 60_000, facts, calls: [], answers: [], ...extra });
const lead = () => row('plan-lead', 'Ines', 'pm', { state: 'waiting', sinceSeconds: 1, waitingFor: ['Greta · developer'] });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// A working agent under its lead, as agents-facts draws it: the lead's card is posted, the agent is a row of the team truth.
async function viewWith(facts, extra = {}) {
  const v = await viewOn('R12', { role: 'agents' });
  await ready(v);
  await post(v, card('lead', 'pm', { name: 'Ines', enginePlan: 'plan-lead' }));
  await team(v, [lead(), row('plan-pm', 'Greta', 'developer', facts, { parentPlanId: 'plan-lead', brief: 'Fix the failing LeadLoopTest', ...extra })]);
  return v;
}
const hireFacts = v => v.$('.hire[data-plan-id="plan-pm"] .hire-facts')?.textContent;

test('(a) a working hire\'s "In a turn" line counts on with no new state, and new facts show at once', async () => {
  const v = await viewWith({ state: 'working', sinceSeconds: 5 });
  try {
    assert.ok(hireFacts(v)?.startsWith('In a turn 5s'), 'the figure the engine sent, got: ' + hireFacts(v));
    await sleep(2300);
    const m = hireFacts(v)?.match(/^In a turn (\d+)s/);
    assert.ok(m && Number(m[1]) >= 7, 'after 2.3 s with no new state the line reads at least 7 s, got: ' + hireFacts(v));
  } finally { v.dispose(); }
});

test('(b) a waiting hire\'s "Waiting" line counts on with no new state', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('lead', 'pm', { name: 'Ines', enginePlan: 'plan-lead' }));
    await team(v, [lead(), row('plan-pm', 'Greta', 'developer', { state: 'waiting', sinceSeconds: 5, waitingFor: ['Ines · pm'] }, { parentPlanId: 'plan-lead' })]);
    assert.ok(hireFacts(v)?.startsWith('Waiting 5s'), 'the figure the engine sent, got: ' + hireFacts(v));
    await sleep(2300);
    const m = hireFacts(v)?.match(/^Waiting (\d+)s/);
    assert.ok(m && Number(m[1]) >= 7, 'after 2.3 s the waiting line reads at least 7 s, got: ' + hireFacts(v));
  } finally { v.dispose(); }
});

test('(c) the "now: <call> (n s)" figure counts on with no new state', async () => {
  const v = await viewWith({ state: 'working', sinceSeconds: 125, currentCall: 'run_tests LeadLoopTest', currentCallSeconds: 40 });
  try {
    assert.ok(hireFacts(v)?.includes('now: run_tests LeadLoopTest (40s)'), 'the figure the engine sent, got: ' + hireFacts(v));
    await sleep(2300);
    const m = hireFacts(v)?.match(/now: run_tests LeadLoopTest \((\d+)s\)/);
    assert.ok(m && Number(m[1]) >= 42, 'after 2.3 s the call figure reads at least 42 s, got: ' + hireFacts(v));
  } finally { v.dispose(); }
});

test('(d) new facts set the figure at once and the count goes on from them, not from the old count', async () => {
  const v = await viewWith({ state: 'working', sinceSeconds: 5 });
  try {
    await sleep(2300);
    await team(v, [lead(), row('plan-pm', 'Greta', 'developer', { state: 'working', sinceSeconds: 40 }, { parentPlanId: 'plan-lead' })]);
    assert.ok(hireFacts(v)?.startsWith('In a turn 40s'), 'new facts show 40 at once, got: ' + hireFacts(v));
    await sleep(1100);
    const m = hireFacts(v)?.match(/^In a turn (\d+)s/);
    assert.ok(m && Number(m[1]) >= 40 && Number(m[1]) <= 42, 'the count goes on from 40 (40 to 42 after 1.1 s), got: ' + hireFacts(v));
  } finally { v.dispose(); }
});
