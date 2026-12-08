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
