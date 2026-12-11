// What the core knows of the Team/Single mode: one select option, `mode`, with the values team and single. The engine's option is told apart
// from Claude's permission mode (also `mode`) by its values. The view's control and the editor's command read the mode through the same
// function, so they cannot disagree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODE_OPTION, modeOf } from '../dist/view-entry.js';
import { MODE_OPTION_ID, MODE_VALUES, isEngineModeOption } from '@jawata/acp-contract';
import { chatOn } from './play.mjs';

const session = (configOptions) => ({ sessionId: 's', agentName: 'a', title: null, cwd: undefined, modes: null, models: null, configOptions, availableCommands: [] });
const engineMode = (currentValue, over = {}) => ({ id: 'mode', name: 'Mode', type: 'select', currentValue, options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }], ...over });
const claudePermissionMode = { id: 'mode', name: 'Permission mode', type: 'select', currentValue: 'default', options: [
  { value: 'default', name: 'Default' }, { value: 'acceptEdits', name: 'Accept edits' }, { value: 'plan', name: 'Plan' }, { value: 'auto', name: 'Auto' }, { value: 'bypassPermissions', name: 'Bypass permissions' }] };

test('the option id is the one the contract names, and the values are team then single', () => {
  assert.equal(MODE_OPTION, MODE_OPTION_ID);
  assert.deepEqual([...MODE_VALUES], ['team', 'single']);
});

test('team is on exactly when the agent reports team', () => {
  assert.deepEqual(modeOf(session([engineMode('team')])), { team: true });
  assert.deepEqual(modeOf(session([engineMode('single')])), { team: false });
});

test('a missing session, a session without the option, Claude\'s permission mode and a boolean mode option say nothing', () => {
  assert.equal(modeOf(null), null);
  assert.equal(modeOf(session(null)), null);
  assert.equal(modeOf(session([{ id: 'model', type: 'select', currentValue: 'a', options: [] }])), null);
  assert.equal(modeOf(session([claudePermissionMode])), null);
  assert.equal(modeOf(session([engineMode('team', { type: 'boolean' })])), null);
});

test('a state changed from outside the chat: the agent announces the mode team and single, no press, and the chat follows both', async () => {
  const c = chatOn('R11');
  try {
    await c.sessions.connectToAgent('agent');
    const id = c.sessions.getActiveSessionId();
    const say = (value) => c.updates.publish({ sessionId: id, update: { sessionUpdate: 'config_option_update', configOptions: [engineMode(value)] } });
    say('team');
    assert.deepEqual(modeOf(c.chat.snapshot().session), { team: true });
    say('single');
    assert.deepEqual(modeOf(c.chat.snapshot().session), { team: false });
    assert.deepEqual(c.host.traffic.filter(t => t.direction === 'send' && t.message.method === 'session/set_config_option'), [], 'nothing was sent');
  } finally { c.dispose(); }
});

test('the live R11 replay: the session opens on single, a change to team shows team, and a change back to single shows single', async () => {
  const c = chatOn('R11');
  try {
    await c.sessions.connectToAgent('agent');
    assert.deepEqual(modeOf(c.chat.snapshot().session), { team: false }, 'R11 opens on single');
    await c.port.deliver({ type: 'setConfigOption', configId: MODE_OPTION, value: 'team' });
    await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(modeOf(c.chat.snapshot().session), { team: true }, 'after the change to team');
    await c.port.deliver({ type: 'setConfigOption', configId: MODE_OPTION, value: 'single' });
    await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(modeOf(c.chat.snapshot().session), { team: false }, 'after the change back to single');
  } finally { c.dispose(); }
});

test('modeOf recognises an option exactly when acp-contract\'s isEngineModeOption does', () => {
  const reversed = { id: 'mode', type: 'select', currentValue: 'single', options: [{ value: 'single', name: 'Single' }, { value: 'team', name: 'Team' }] };
  const booleanMode = { id: 'mode', type: 'boolean', currentValue: true, options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }] };
  const noOptions = { id: 'mode', type: 'select', currentValue: 'team', options: [] };
  const otherId = { id: 'other', type: 'select', currentValue: 'team', options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }] };
  for (const [name, option] of [['the engine entry', engineMode('team')], ['the values in the wrong order', reversed], ['Claude\'s permission mode', claudePermissionMode], ['a boolean mode with team and single', booleanMode], ['a select with id mode and no options', noOptions], ['another id with team and single', otherId]]) {
    assert.equal(modeOf(session([option])) !== null, isEngineModeOption(option), name);
  }
});
