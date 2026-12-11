// C3 (28h-z42, reopened after the C2c audit, finding 3): a hire the engine is no longer running leaves the live card. A working card whose plan
// id is in neither the engine's running list nor its ended list takes the hire state `unnamed` once the engine has answered with a hire; a
// nameless working card leaves the same way when the engine's answer names hires and lists none for the card. The rule is one branch of
// `withTeam` in view-state.ts. Tests (c), (d), (f) and (g) pin behaviour that already held (PIN).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { everRan, initialViewState, isWorking, reduce } from '../dist/view-state.js';

const card = (planId, extra = {}) => ({ planId, seat: 'pm', seatCommand: '/pm', task: 'brief', brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 0, tokens: 0, ...extra });
const row = (planId, name, seat, extra = {}) => ({ planId, name, seat, task: 'task of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
  elapsedMs: 5000, facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests LeadLoopTest', currentCallSeconds: 2, lastSaid: 'Red as expected.' },
  calls: ['run_tests LeadLoopTest'], answers: [], ...extra });
const find = (state, planId) => state.hires.find(h => h.planId === planId);

test('(a) a working card in neither list, while the engine lists another hire, is not working and is an attempt, not an agent', () => {
  let state = { ...initialViewState(), hires: [card('call-x', { enginePlan: 'plan-x', name: 'Ines' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-other', 'Greta', 'developer')], ended: [] });
  const gone = find(state, 'call-x');
  assert.equal(isWorking(gone), false, 'a card the engine no longer runs is still working');
  assert.equal(everRan(gone), false, 'a card the engine no longer runs is still an agent, not an attempt');
});

test('(b) the same card in the engine\'s running list stays working', () => {
  let state = { ...initialViewState(), hires: [card('call-x', { enginePlan: 'plan-x', name: 'Ines' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-x', 'Ines', 'pm'), row('plan-other', 'Greta', 'developer')], ended: [] });
  assert.equal(isWorking(find(state, 'call-x')), true, 'a card the engine runs was taken out of the working list');
});

test('(c) PIN: the same card in the engine\'s ended list takes that end', () => {
  let state = { ...initialViewState(), hires: [card('call-x', { enginePlan: 'plan-x', name: 'Ines' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-other', 'Greta', 'developer')], ended: [{ planId: 'plan-x', state: 'done' }] });
  assert.equal(find(state, 'call-x').state, 'done', 'a card whose hire the engine lists as ended did not take that end');
});

test('(d) PIN: with an empty team answer nothing changes', () => {
  let state = { ...initialViewState(), hires: [card('call-x', { enginePlan: 'plan-x', name: 'Ines' })] };
  state = reduce(state, { type: 'teamTruth', running: [], ended: [] });
  assert.equal(find(state, 'call-x').state, 'running', 'an empty answer changed a card');
});

test('(e) a nameless working card with no named hire after it, while the engine names another hire and lists none for the card, is not working', () => {
  // the named card comes first, so the nameless rule of the older code (which needs a named card after the nameless one) does not reach it
  let state = { ...initialViewState(), hires: [card('call-m', { enginePlan: 'plan-m', name: 'Ines' }), card('call-n', { enginePlan: 'plan-n' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-m', 'Ines', 'pm')], ended: [] });
  assert.equal(isWorking(find(state, 'call-n')), false, 'a nameless card the engine does not run is still working');
});

test('(f) PIN: the same nameless card with a row in the engine\'s running list stays working', () => {
  let state = { ...initialViewState(), hires: [card('call-m', { enginePlan: 'plan-m', name: 'Ines' }), card('call-n', { enginePlan: 'plan-n' })] };
  state = reduce(state, { type: 'teamTruth', running: [row('plan-m', 'Ines', 'pm'), row('plan-n', 'Greta', 'developer')], ended: [] });
  assert.equal(isWorking(find(state, 'call-n')), true, 'a nameless card the engine runs was taken out of the working list');
});

test('(g) PIN: with no engine answer the nameless card stays as the agent sent it', () => {
  let state = { ...initialViewState(), hires: [card('call-m', { enginePlan: 'plan-m', name: 'Ines' })] };
  state = reduce(state, { type: 'hireChanged', hire: card('call-n') });
  assert.equal(find(state, 'call-n').state, 'running', 'a card with no engine answer changed');
});
