// 28h-bugfixes Phase 1b H5, his words 2026-12-03: "If this would be displayed in agent control I could see by myself" and "we can unfold the
// tool calls". A working agent's card says what the engine saw it do (working or waiting, the call it is on, its last test run) and, apart,
// its own last sentence; an agent no event drew is drawn from the engine's list; unfolded, its calls and jawata's answers show.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';

after(closeDom);

const card = (planId, seat, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 10, ...extra } } });
const team = (v, running) => act(async () => { v.port.post({ type: 'teamTruth', running }); });
const row = (planId, name, seat, facts, extra = {}) => ({ planId, name, seat, task: 'task of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
  elapsedMs: 60_000, facts, calls: ['search_symbols HireRegistry', 'run_tests LeadLoopTest'], answers: [{ tool: 'run_tests', answer: '{"summary":{"total":13,"failed":1}}' }], ...extra });

test('a working agent shows what the engine saw it do and, apart, its own last sentence; a waiting one says on whom it waits', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', { name: 'Ines', enginePlan: 'plan-pm' }));
    await team(v, [
      row('plan-pm', 'Ines', 'pm', { state: 'waiting', sinceSeconds: 80, waitingFor: ['Greta · developer'] }),
      row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 125, currentCall: 'run_tests LeadLoopTest', currentCallSeconds: 40,
        lastTests: '12 of 13 passed, 1 failed', lastSaid: 'Red as expected; now the fix.' }, { parentPlanId: 'plan-pm' }),
    ]);
    const facts = id => v.$(`.hire[data-plan-id="${id}"] .hire-facts`)?.textContent;
    assert.equal(facts('pm'), 'Waiting 1m 20s · on Greta · developer', 'the waiting lead\'s line');
    assert.equal(facts('plan-dev'), 'Working 2m 05s · now: run_tests LeadLoopTest (40s) · last tests: 12 of 13 passed, 1 failed',
      'THE CLAIM: the agent no event drew has a card, and it says what the engine saw it do');
    assert.equal(v.$('.hire[data-plan-id="plan-dev"] .hire-said')?.textContent, 'Said: Red as expected; now the fix.', 'its own last sentence is shown, marked as said');
    assert.equal(v.$('.hire[data-plan-id="pm"] .hire-said'), null, 'CONTROL: an agent that wrote nothing shows no sentence');
  } finally { v.dispose(); }
});

test('unfolded, an agent the transcript does not list shows the calls the engine keeps and what jawata answered them', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', { name: 'Ines', enginePlan: 'plan-pm' }));
    await team(v, [row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 5 }, { parentPlanId: 'plan-pm' })]);
    await v.click(v.$('.hire[data-plan-id="plan-dev"] .hire-fold'));
    await v.settle(() => v.$('.hire[data-plan-id="plan-dev"] .hire-answer'));
    const dev = v.$('.hire[data-plan-id="plan-dev"]');
    assert.deepEqual([...dev.querySelectorAll('.hire-turn.tool')].map(e => e.textContent), ['search_symbols HireRegistry', 'run_tests LeadLoopTest']);
    assert.equal(dev.querySelector('.hire-answer').textContent, 'run_tests {"summary":{"total":13,"failed":1}}');
    assert.match(dev.querySelector('[data-section="answers"] .hire-section-title').textContent, /jawata answers \(1\)/);
  } finally { v.dispose(); }
});
