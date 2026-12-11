// 28h-bugfixes Phase 1b H5, his words 2026-12-03: "If this would be displayed in agent control I could see by myself" and "we can unfold the
// tool calls". A working agent's card says what the engine saw it do (working or waiting, the call it is on, its last test run) and, apart,
// its own last sentence; an agent no event drew is drawn from the engine's list; unfolded, its calls and jawata's answers show.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { intentsOf, post, ready } from './agents-shared.mjs';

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
    await post(v, card('dev-earlier', 'developer', { name: 'Joe', state: 'done' }));
    await team(v, [
      row('plan-pm', 'Ines', 'pm', { state: 'waiting', sinceSeconds: 80, waitingFor: ['Greta · developer'] }),
      row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 125, currentCall: 'run_tests LeadLoopTest', currentCallSeconds: 40,
        lastTests: '12 of 13 passed, 1 failed', steps: '1 of 3 passed', kickOff: 'missing: no STEP line in its first 130 s', lastSaid: 'Red as expected; now the fix.' },
        { parentPlanId: 'plan-pm', brief: 'Fix the failing LeadLoopTest' }),
    ]);
    const facts = id => v.$(`.hire[data-plan-id="${id}"] .hire-facts`)?.textContent;
    assert.equal(facts('pm'), 'Waiting 1m 20s · on Greta · developer', 'the waiting lead\'s line');
    assert.equal(facts('plan-dev'), 'In a turn 2m 05s · now: run_tests LeadLoopTest (40s) · steps: 1 of 3 passed · no word yet on what it does',
      'THE CLAIM: the agent no event drew has a card, and it says what the engine saw it do');
    assert.equal(v.$('.hire[data-plan-id="plan-dev"] .hire-said')?.textContent, 'Says: Red as expected; now the fix.', 'its own last sentence is shown, marked as its words');
    assert.equal(v.$('.hire[data-plan-id="plan-dev"] .hire-step'), null, 'C1b U1: the agent\'s words are shown once, not again as "Now:"');
    assert.equal(v.$('.hire[data-plan-id="plan-dev"] .hire-seat').textContent, 'Greta · developer (/developer)', 'C1b U3: a card drawn from the engine\'s list names the command of its role');
    assert.equal(v.$('.hire[data-plan-id="pm"] .hire-said'), null, 'CONTROL: an agent that wrote nothing shows no sentence');
  } finally { v.dispose(); }
});

test('28h-bugfixes H15, H24: a working agent\'s line says how its session started; one whose facts say nothing of it shows no such part', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', { name: 'Ines', enginePlan: 'plan-pm' }));
    await team(v, [
      row('plan-pm', 'Ines', 'pm', { state: 'working', sinceSeconds: 10, session: 'from a handover' }),
      row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 10 }, { parentPlanId: 'plan-pm' }),
    ]);
    const session = id => v.$(`.hire[data-plan-id="${id}"] .hire-fact-session`)?.textContent;
    assert.equal(session('pm'), 'session: from a handover', 'THE CLAIM: the card does not say the agent started from a handover');
    assert.equal(session('plan-dev'), undefined, 'CONTROL: facts that say nothing of the session show it');
  } finally { v.dispose(); }
});

test('28h-bugfixes H10: a lead whose Upward message its own lead has not answered says on its card that it waits for that lead; one that asked nothing says no such thing', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', { name: 'Ines', enginePlan: 'plan-pm' }));
    await team(v, [
      row('plan-pm', 'Ines', 'pm', { state: 'waiting', sinceSeconds: 30, waitingFor: ['Henrik · chief-engineer'] }),
      row('plan-ce', 'Henrik', 'chief-engineer', { state: 'waiting', sinceSeconds: 20, waitingFor: ['Greta · developer'], waitingForLead: 'Ines' },
        { parentPlanId: 'plan-pm' }),
    ]);
    const facts = id => v.$(`.hire[data-plan-id="${id}"] .hire-facts`)?.textContent;
    assert.equal(facts('plan-ce'), 'Waiting 20s · on Greta · developer · for its lead Ines', 'THE CLAIM: the card does not say the lead waits for its own lead');
    assert.equal(facts('pm'), 'Waiting 30s · on Henrik · chief-engineer', 'CONTROL: a lead that asked nothing above says nothing of it');
  } finally { v.dispose(); }
});

test('unfolded, a running agent lists the calls the engine keeps, each jawata call with its input and a readable answer', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', { name: 'Ines', enginePlan: 'plan-pm' }));
    await team(v, [row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 5 },
      { parentPlanId: 'plan-pm', calls: ['run_tests FirstTest', 'search_symbols HireRegistry', 'run_tests LeadLoopTest'],
        answers: [{ tool: 'run_tests', input: '{"scope":"LeadLoopTest"}', answer: '{"summary":{"total":13,"failed":1}}', callIndex: 0 }] })]);
    await v.click(v.$('.hire[data-plan-id="plan-dev"] .hire-fold'));
    await v.settle(() => v.$('.hire[data-plan-id="plan-dev"] .hire-call-answered'));
    const dev = v.$('.hire[data-plan-id="plan-dev"]');
    assert.deepEqual([...dev.querySelectorAll('.hire-turn.tool')].map(e => e.querySelector('summary')?.textContent ?? e.textContent),
      ['✓run_tests FirstTest → 13 tests, 1 failed', 'search_symbols HireRegistry', 'run_tests LeadLoopTest'],
      'THE CLAIM: the answer stands under the call the engine tied it to, and the run_tests call still running shows none');
    assert.equal(dev.querySelector('.hire-call-answered .hire-answer-input').textContent, 'Input: {"scope":"LeadLoopTest"}');
    assert.equal(dev.querySelector('.hire-call-answered .hire-answer').textContent, 'Answer: {"summary":{"total":13,"failed":1}}');
    assert.equal(dev.querySelector('[data-section="answers"]'), null, 'C1b U2: the answers are no separate list');
  } finally { v.dispose(); }
});

// 28hb-2c I1: an answered engine call carries the status mark the principal's calls carry, first in its summary
const answeredCall = async (answers) => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', { name: 'Ines', enginePlan: 'plan-pm' }));
    await team(v, [row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 5 },
      { parentPlanId: 'plan-pm', calls: ['run_tests FirstTest', 'search_symbols HireRegistry'], answers })]);
    await v.click(v.$('.hire[data-plan-id="plan-dev"] .hire-fold'));
    await v.settle(() => v.$('.hire[data-plan-id="plan-dev"] .hire-turn.tool'));
    return v.$('.hire[data-plan-id="plan-dev"]');
  } finally { v.dispose(); }
};

test('I1 (a): an answered engine call in an unfolded running agent shows one completed mark, first in its summary', async () => {
  const dev = await answeredCall([{ tool: 'run_tests', answer: '{"summary":{"total":13,"failed":0}}', callIndex: 0 }]);
  const summary = dev.querySelector('.hire-call-answered summary');
  assert.equal(summary.firstElementChild?.className, 'tc-icon completed', 'THE CLAIM: the answered call has no status mark first in its summary');
  assert.equal(summary.firstElementChild.textContent, '✓');
  assert.equal(dev.querySelectorAll('.tc-icon').length, 1, 'exactly one mark: the search with no answer draws none');
});

test('I1 (b): an engine call whose answer starts with failed: shows one failed mark, first in its summary', async () => {
  const dev = await answeredCall([{ tool: 'run_tests', answer: 'failed: the engine refused the call', callIndex: 0 }]);
  const summary = dev.querySelector('.hire-call-answered summary');
  assert.equal(summary.firstElementChild?.className, 'tc-icon failed', 'THE CLAIM: a failed answer does not draw the failed mark');
  assert.equal(summary.firstElementChild.textContent, '✗');
});

test('I1 (c): a call with no answer draws no status mark', async () => {
  const dev = await answeredCall([]);
  assert.equal(dev.querySelectorAll('.tc-icon').length, 0, 'CONTROL: a call the engine has no answer for drew a mark, but its state is unknown');
});

test('C1b A9: while an agent works, the principal\'s row offers Ask the team, which sends the principal the ask', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    await post(v, card('pm', 'pm', { name: 'Ines' }));
    await v.click(v.$('.hire-ask-team'));
    assert.ok(intents.some(i => i.type === 'sendPrompt' && /Ask the team what each agent is really doing/.test(i.text)), 'the button sent no ask: ' + JSON.stringify(intents));
  } finally { v.dispose(); }
});

test('2b_1 item 6: the Ask the team button names the team tool, and no longer the hire tool', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    await post(v, card('pm', 'pm', { name: 'Ines' }));
    await v.click(v.$('.hire-ask-team'));
    const sent = intents.filter(i => i.type === 'sendPrompt' && /Ask the team what each agent is really doing/.test(i.text));
    assert.equal(sent.length, 1, 'the button sent no ask: ' + JSON.stringify(intents));
    assert.ok(sent[0].text.includes('the team tool, action ask'), 'the ask does not name the team tool: ' + sent[0].text);
    assert.ok(!/\bhire\b/i.test(sent[0].text), 'the ask still names the hire tool: ' + sent[0].text);
  } finally { v.dispose(); }
});

// 28hb-172: the Says line of a working agent carries how long ago it wrote that sentence
const saidOf = async (lastSaidSeconds) => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const facts = { state: 'working', sinceSeconds: 5, lastSaid: 'Red as expected; now the fix.', ...(lastSaidSeconds === undefined ? {} : { lastSaidSeconds }) };
    await team(v, [row('plan-dev', 'Greta', 'developer', facts, { parentPlanId: 'plan-pm' })]);
    return v.$('.hire[data-plan-id="plan-dev"] .hire-said')?.textContent;
  } finally { v.dispose(); }
};

test('28hb-172: a working agent\'s Says line is followed by its age in seconds, as "(N s ago)"', async () => {
  assert.equal(await saidOf(12), 'Says: Red as expected; now the fix. (12 s ago)', 'THE CLAIM: the Says line shows no age of its sentence');
});

test('28hb-172: under a minute the age is in seconds, from a minute on in whole minutes rounded down', async () => {
  assert.equal(await saidOf(59), 'Says: Red as expected; now the fix. (59 s ago)');
  assert.equal(await saidOf(60), 'Says: Red as expected; now the fix. (1 min ago)');
  assert.equal(await saidOf(125), 'Says: Red as expected; now the fix. (2 min ago)');
  assert.equal(await saidOf(0), 'Says: Red as expected; now the fix. (0 s ago)');
});

test('28hb-172: a working agent whose facts carry no lastSaidSeconds shows its sentence with no age', async () => {
  assert.equal(await saidOf(undefined), 'Says: Red as expected; now the fix.', 'CONTROL: an absent age was shown as text');
});
