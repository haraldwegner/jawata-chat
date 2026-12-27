// 28hb-135 (his order 2026-12-08: 'We need to send a warning that not all hires have a working model -> In Agent control or VS Code status
// line'): the engine tells the chat, agent by agent, what keeps an agent from loading (`jawata/loadError` on a session_info_update), and since
// 28hb-135 also each seat of the working chain whose hire cannot start. The VS Code status line showed these; the view state now keeps them
// too, so Agent Control can: one line per agent, an empty reason taking it back, and none kept for another conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, initialViewState } from '../dist/view-state.js';
import { VIEW_CONTRACT_VERSION } from '../dist/view.js';

const told = (agent, why) => ({
  type: 'sessionUpdate', sessionId: 's1', update: { sessionUpdate: 'session_info_update', _meta: { 'jawata/loadError': { agent, why } } },
});
const session = (sessionId) => ({ type: 'state', contractVersion: VIEW_CONTRACT_VERSION, activeSessionId: sessionId,
  session: { sessionId, agentName: 'jawata', title: 'kept', cwd: '/w', modes: null, models: null, configOptions: null, availableCommands: [] } });

test('each agent the engine says cannot load is kept with why, an empty reason takes it back, and the title is left alone', () => {
  let state = reduce(initialViewState(), session('s1'));
  state = reduce(state, told('tester', 'tester: no program is set for it. A hire of it will be refused.'));
  state = reduce(state, told('developer', 'developer: Cursor is not logged in'));
  state = reduce(state, told('developer', ''));

  assert.deepEqual(state.notLoaded, { tester: 'tester: no program is set for it. A hire of it will be refused.' });
  assert.equal(state.session.title, 'kept', 'a notice changed the title');
});

test('another conversation starts with no notices of the one before', () => {
  let state = reduce(initialViewState(), session('s1'));
  state = reduce(state, told('tester', 'tester: no program is set for it'));
  state = reduce(state, session('s2'));

  assert.deepEqual(state.notLoaded, {});
});

// 28i R1.2 round 8 step 8f, ruling 42: a notice belongs to the hires of its seat and leaves with them.
const hire = (planId, seat, state, parentPlanId) => ({ type: 'sessionUpdate', sessionId: 's1', update: { sessionUpdate: 'tool_call', toolCallId: planId, title: 'x', status: 'pending',
  _meta: { 'jawata/hire': { planId, seat, brain: 'b', model: 'm', state, elapsedMs: 1, tokens: 0, ...(parentPlanId ? { parentPlanId } : {}) } } } });
const withNotices = (...pairs) => pairs.reduce((state, [agent, why]) => reduce(state, told(agent, why)), reduce(initialViewState(), session('s1')));

test('a failed hire card keeps its own seat notice, and a running card of the seat then takes it away while the main notice stays', () => {
  let state = withNotices(['developer', 'developer: Cursor is not logged in'], ['main', 'main: no model']);
  state = reduce(state, hire('F', 'developer', 'failed'));
  assert.ok(state.notLoaded.developer, 'a failed card of the seat took its own notice away');

  state = reduce(state, hire('R', 'developer', 'running'));
  assert.deepEqual(state.notLoaded, { main: 'main: no model' });
});

test('a done card of the seat takes its notice away', () => {
  let state = withNotices(['developer', 'developer: Cursor is not logged in']);
  state = reduce(state, hire('D', 'developer', 'done'));
  assert.deepEqual(state.notLoaded, {});
});

test('a failed hire of the seat is handled when its lead ends: the lead running keeps the notice, the lead done takes it away', () => {
  let state = reduce(initialViewState(), session('s1'));
  state = reduce(state, hire('F', 'developer', 'failed', 'L'));
  state = reduce(state, told('developer', 'developer: Cursor is not logged in'));

  state = reduce(state, hire('L', 'chief', 'running'));
  assert.ok(state.notLoaded.developer, 'a lead still running took the notice away');

  state = reduce(state, hire('L', 'chief', 'done'));
  assert.deepEqual(state.notLoaded, {});
});

test('a notice that arrives after a running card of its seat stays', () => {
  let state = reduce(initialViewState(), session('s1'));
  state = reduce(state, hire('D', 'developer', 'running'));
  state = reduce(state, told('developer', 'developer: Cursor is not logged in'));
  assert.deepEqual(state.notLoaded, { developer: 'developer: Cursor is not logged in' });
});

test('a card of another seat leaves the notice of this seat alone', () => {
  let state = withNotices(['developer', 'developer: Cursor is not logged in']);
  state = reduce(state, hire('Q', 'qa', 'running'));
  assert.deepEqual(state.notLoaded, { developer: 'developer: Cursor is not logged in' });
});

test('a card of seat developer does not take away the main notice', () => {
  let state = withNotices(['main', 'main: no model']);
  state = reduce(state, hire('D', 'developer', 'done'));
  assert.deepEqual(state.notLoaded, { main: 'main: no model' });
});
