// CR1 (D1c), the Team / Single switch: the view of the one plain ACP config option `mode` (the engine's, told apart from Claude's permission
// mode by its values). The switch is the view of the session's option: pressing the unmarked part is session/set_config_option for `mode`, and
// what it shows is what the agent answered. Nothing is shown as changed before the agent answers.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeDom, viewOn } from './dom.mjs';
import { CHAT_CSS } from '../dist/styles.js';

after(closeDom);

const MODE_TITLE = 'Team: jawata hands the work to its agents (project manager, chief engineers, developers, testers). Single: main does the work alone and hires nobody. Holds until you change it. A marked range runs in both.';
const changes = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === 'session/set_config_option')
  .map(t => [t.message.params.configId, t.message.params.value]);
const sent = (v, method) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === method);
const switchEl = (v) => v.$('.switch');
const parts = (v) => v.$$('.switch button.switch-part');
const part = (v, name) => parts(v).find(b => b.textContent === name);
const marked = (v) => parts(v).filter(b => b.classList.contains('on')).map(b => b.textContent);

test('R11: the switch is drawn, Single is marked, and it says what each part means', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    assert.ok(switchEl(v), 'a switch for the mode option');
    assert.deepEqual(parts(v).map(b => b.textContent), ['Team', 'Single']);
    assert.deepEqual(marked(v), ['Single'], 'R11 opens on single');
    assert.equal(switchEl(v).title, MODE_TITLE);
  } finally { v.dispose(); }
});

test('R11: pressing the unmarked part sends mode once; the marking follows the agent\'s answer, and the other part sends the other value', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    await v.click(part(v, 'Team'));
    assert.deepEqual(changes(v), [['mode', 'team']], 'one change, the value of the unmarked part');
    await v.settle(() => marked(v).join() === 'Team');
    assert.deepEqual(marked(v), ['Team'], 'Team is marked once the agent answers team');
    await v.click(part(v, 'Single'));
    assert.deepEqual(changes(v), [['mode', 'team'], ['mode', 'single']]);
    await v.settle(() => marked(v).join() === 'Single');
    assert.deepEqual(marked(v), ['Single']);
  } finally { v.dispose(); }
});

test('R11: the switch shows no change until the agent answers: a press alone marks nothing', async () => {
  // The press is read in the same tick as the click, before any answer from the agent can reach the view: a mark drawn on the press
  // (an optimistic one) would show here.
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    part(v, 'Team').click();
    assert.deepEqual(marked(v), ['Single'], 'nothing is marked on the press: the agent has not answered');
    await v.settle(() => marked(v).join() === 'Team');
    assert.deepEqual(changes(v), [['mode', 'team']], 'the change was sent, once');
    assert.deepEqual(marked(v), ['Team'], 'the mark moves once the agent answers');
  } finally { v.dispose(); }
});

test('a session whose only mode option is Claude\'s permission mode draws no switch', async () => {
  const v = await viewOn('R10');
  try {
    await v.connect();
    await v.settle();
    assert.ok(JSON.stringify(v.session).includes('bypassPermissions'), 'R10 carries Claude\'s permission mode, the case under test');
    assert.equal(switchEl(v), null, 'no switch for Claude\'s permission mode');
  } finally { v.dispose(); }
});

test('a session with no mode option at all draws no switch', async () => {
  const v = await viewOn('R1-jawata');
  try {
    await v.connect();
    await v.settle();
    assert.ok(!JSON.stringify(v.session).includes('"id":"mode"'), 'R1-jawata carries no mode option, the case under test');
    assert.equal(switchEl(v), null, 'no switch without the option');
  } finally { v.dispose(); }
});

test('R11: the autonomy option is drawn nowhere', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    assert.equal(v.$('[data-config-id="autonomy"]'), null, 'no element for the autonomy option');
    assert.equal(v.$('.autonomy-btn'), null, 'no autonomy button');
  } finally { v.dispose(); }
});

test('R11: a typed /autocontinue goes out as an ordinary message and changes no option', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    await v.type('please /autocontinue the plan');
    await v.key('Enter');
    await v.settle(() => sent(v, 'session/prompt').length > 0);
    assert.equal(sent(v, 'session/prompt').length, 1, 'the text was sent as a message');
    assert.deepEqual(changes(v), [], 'no option was changed');
    assert.deepEqual(marked(v), ['Single'], 'the switch still shows single');
  } finally { v.dispose(); }
});

test('the stylesheet holds the switch\'s rule and no longer holds the autonomy button\'s', () => {
  assert.ok(!CHAT_CSS.includes('.autonomy-btn'), 'the autonomy button rule is still there');
  assert.ok(CHAT_CSS.includes('.switch-part.on'), 'the marked part of the switch has no rule');
});
