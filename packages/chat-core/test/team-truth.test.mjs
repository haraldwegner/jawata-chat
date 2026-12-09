// 28h-bugfixes Phase 1b H5, his words 2026-12-03: "completely unknown state ... you absolutely don't know what they do", and Greta, running at
// the stop, was on no card. The panel's cards are laid over the engine's own list of running hires, so every hire that runs has a card, and
// each card carries what the engine saw it do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialViewState, reduce, workingTree } from '../dist/view-state.js';
import { READY_INTENT } from '../dist/view.js';
import { chatOn } from './play.mjs';
import { teamRowOf } from '../dist/test-support.js';

const card = (planId, extra = {}) => ({ planId, seat: 'pm', seatCommand: '/pm', task: 'brief', brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 0, tokens: 0, ...extra });
const row = (planId, name, seat, extra = {}) => ({ planId, name, seat, task: 'task of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
  elapsedMs: 5000, facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests LeadLoopTest', currentCallSeconds: 2, lastSaid: 'Red as expected.' },
  calls: ['search_symbols HireRegistry', 'run_tests LeadLoopTest'], answers: [{ tool: 'run_tests', answer: '{"summary":{"failed":1}}' }], ...extra });

test('three hires running, one whose card came without a name and one no event drew, are three working cards, each with what the engine saw', () => {
  // the pm's card is the principal's hire call, which knows the engine's plan; the tester and Greta were never drawn by an event
  let state = { ...initialViewState(), hires: [card('call-pm', { enginePlan: 'plan-pm' })] };
  state = reduce(state, { type: 'teamTruth', running: [
    row('plan-pm', 'Ines', 'pm'),
    row('plan-tester', 'Henrik', 'test-manager'),
    row('plan-dev', 'Greta', 'developer', { parentPlanId: 'plan-pm' }),
  ] });

  const shown = workingTree(state.hires).map(r => `${r.depth}:${r.hire.name}:${r.hire.planId}`);
  assert.deepEqual(shown, ['0:Ines:call-pm', '1:Greta:plan-dev', '0:Henrik:plan-tester'], 'THE CLAIM: the card list is not the engine\'s running list');
  const greta = state.hires.find(h => h.planId === 'plan-dev');
  assert.equal(greta.workingOn, 'task of plan-dev', 'the card drawn from the registry lost the task');
  assert.equal(greta.facts.currentCall, 'run_tests LeadLoopTest');
  assert.equal(greta.facts.lastSaid, 'Red as expected.');
  assert.deepEqual(greta.calls, ['search_symbols HireRegistry', 'run_tests LeadLoopTest']);
  assert.equal(state.hires.find(h => h.planId === 'call-pm').name, 'Ines', 'the card that came without a name took the registry\'s');
});

test('a card the agent sends again keeps the engine\'s facts while its hire works; once the engine runs it no more, the facts go and the card stays', () => {
  let state = { ...initialViewState(), hires: [card('call-pm', { enginePlan: 'plan-pm' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-pm', 'Ines', 'pm')] });
  state = reduce(state, { type: 'hireChanged', hire: card('call-pm', { name: 'Ines', elapsedMs: 9000 }) });
  const resent = state.hires.find(h => h.planId === 'call-pm');
  assert.equal(resent.facts?.state, 'working', 'a resent card dropped the facts');
  assert.equal(resent.enginePlan, 'plan-pm', 'a resent card dropped the engine plan');

  state = reduce(state, { type: 'teamTruth', running: [] });
  const gone = state.hires.find(h => h.planId === 'call-pm');
  assert.ok(gone, 'CONTROL: a card was removed because its hire left the running list; its end comes by its own event');
  assert.equal(gone.facts, undefined, 'a hire the engine runs no more still showed live facts');
});

test('28h-bugfixes H10, H15, H24: a row of the engine\'s team answer keeps whom a lead waits for above it and how its session started; an empty value is left out', () => {
  const [kept] = teamRowOf({ planId: 'plan-ce', name: 'Henrik', seat: 'chief-engineer',
    facts: { state: 'waiting', sinceSeconds: 20, waitingFor: ['Greta · developer'], waitingForLead: 'Ines', session: 'continued' } });
  assert.equal(kept.facts.waitingForLead, 'Ines', 'THE CLAIM: the engine\'s waitingForLead was dropped on the way to the panel');
  assert.equal(kept.facts.session, 'continued', 'the engine\'s session was dropped on the way to the panel');
  assert.deepEqual(kept.facts.waitingFor, ['Greta · developer']);
  const [bare] = teamRowOf({ planId: 'plan-dev', facts: { state: 'working', sinceSeconds: 1, waitingForLead: '', session: '' } });
  assert.equal('waitingForLead' in bare.facts, false, 'CONTROL: an empty waitingForLead is shown as one');
  assert.equal('session' in bare.facts, false, 'CONTROL: an empty session is shown as one');
});

test('28hb-172: a row of the engine\'s team answer keeps how many seconds ago its agent last wrote text; a missing or non-number value is left out', () => {
  const [aged] = teamRowOf({ planId: 'plan-dev', name: 'Greta', seat: 'developer',
    facts: { state: 'working', sinceSeconds: 5, lastSaid: 'x', lastSaidSeconds: 12 } });
  assert.equal(aged.facts.lastSaidSeconds, 12, 'THE CLAIM: the engine\'s lastSaidSeconds was dropped on the way to the panel');
  const [none] = teamRowOf({ planId: 'plan-dev', facts: { state: 'working', sinceSeconds: 5, lastSaid: 'x' } });
  assert.equal('lastSaidSeconds' in none.facts, false, 'CONTROL: an absent lastSaidSeconds is shown as one');
  const [soon] = teamRowOf({ planId: 'plan-dev', facts: { state: 'working', sinceSeconds: 5, lastSaid: 'x', lastSaidSeconds: 'soon' } });
  assert.equal('lastSaidSeconds' in soon.facts, false, 'CONTROL: a lastSaidSeconds that is not a number is shown as one');
});

test('the controller asks the engine on ready and tells the page the running hires once, and an engine without the request is not asked again', async () => {
  const c = chatOn('R1');
  try {
    await c.sessions.connectToAgent('agent');
    let asked = 0;
    c.sessions.hireTeam = async () => { asked += 1; return { running: [row('plan-pm', 'Ines', 'pm')], ended: [] }; };
    await c.port.deliver(READY_INTENT);
    await new Promise(r => setTimeout(r, 50));
    await c.port.deliver(READY_INTENT);
    await new Promise(r => setTimeout(r, 50));
    const told = c.port.toView.filter(m => m.type === 'teamTruth');
    assert.ok(asked >= 2, 'a page that said ready was not drawn the engine\'s hires at once');
    assert.equal(told.length, 2, 'each ready is told the running hires once (a reconnect is drawn again)');
    assert.equal(told[0].running[0].name, 'Ines');

    // C1b A10: a failure that is not a missing request is asked again at the next ask
    c.sessions.hireTeam = async () => { asked += 1; throw new Error('No connection for session: s'); };
    let before = asked;
    await c.port.deliver(READY_INTENT);
    await new Promise(r => setTimeout(r, 50));
    await c.port.deliver(READY_INTENT);
    await new Promise(r => setTimeout(r, 50));
    assert.equal(asked - before, 2, 'a passing failure stopped the asking for good');

    c.sessions.hireTeam = async () => { asked += 1; const e = new Error('Method not found: _jawata/hire/team'); e.code = -32601; throw e; };
    before = asked;
    await c.port.deliver(READY_INTENT);
    await new Promise(r => setTimeout(r, 50));
    await c.port.deliver(READY_INTENT);
    await new Promise(r => setTimeout(r, 50));
    assert.equal(asked - before, 1, 'an engine without the request was asked again');
    assert.ok(c.host.logged.some(l => /has no request for the running hires/.test(l)), 'the log does not say the engine has no such request');
  } finally { c.dispose(); }
});

test('C1b A7, R4: a card the nameless rule hid is shown again while the engine runs its hire; a card whose end event was missed ends with the engine\'s list; the agent\'s own card replaces a drawn one without a second card', () => {
  let state = { ...initialViewState(), hires: [card('call-pm', { enginePlan: 'plan-pm', state: 'unnamed' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-pm', 'Ines', 'pm'), row('plan-dev', 'Greta', 'developer', { parentPlanId: 'plan-pm' })], ended: [] });
  assert.equal(state.hires.find(h => h.planId === 'call-pm').state, 'running', 'THE CLAIM: a card the engine runs stayed hidden as never named');

  // the developer's own card arrives later, with its own id and the engine's plan
  state = reduce(state, { type: 'hireChanged', hire: card('call-dev', { enginePlan: 'plan-dev', seat: 'developer', name: 'Greta', parentPlanId: 'call-pm' }) });
  assert.deepEqual(state.hires.map(h => h.planId), ['call-pm', 'call-dev'], 'the drawn card and the agent\'s own card are both shown');
  assert.equal(state.hires.find(h => h.planId === 'call-dev').facts?.state, 'working', 'the own card lost the engine\'s facts');

  state = reduce(state, { type: 'teamTruth', running: [row('plan-pm', 'Ines', 'pm')], ended: [{ planId: 'plan-dev', state: 'failed' }] });
  assert.equal(state.hires.find(h => h.planId === 'call-dev').state, 'failed', 'a card whose end event was missed stays working');
  assert.equal(state.hires.find(h => h.planId === 'call-pm').state, 'running', 'CONTROL: a card the engine still runs was ended');
});
