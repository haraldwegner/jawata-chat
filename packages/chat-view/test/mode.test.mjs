// CR1 (D1c), the Team / Single switch: the view of the one plain ACP config option `mode` (the engine's, told apart from Claude's permission
// mode by its values). The switch is the view of the session's option: pressing the unmarked part is session/set_config_option for `mode`, and
// what it shows is what the agent answered. Nothing is shown as changed before the agent answers.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeDom, viewOn } from './dom.mjs';
import { CHAT_CSS } from '../dist/styles.js';

after(closeDom);

const MODE_TITLE = 'Team: jawata hands the work to its agents (project manager, chief engineers, developers, testers). Single: main works alone and hires only reviewers and, on your release word, the release manager. Holds until you change it. A marked range runs in both.';
const changes = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === 'session/set_config_option')
  .map(t => [t.message.params.configId, t.message.params.value]);
const sent = (v, method) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === method);
const switchEl = (v) => v.$('.switch');
const parts = (v) => v.$$('.switch button.switch-part');
const part = (v, name) => parts(v).find(b => b.textContent === name);
const marked = (v) => parts(v).filter(b => b.classList.contains('on')).map(b => b.textContent);
// The colour of a part comes from the stylesheet's .switch-part.on rule: the part in use carries the class on, and no part carries an
// inline style attribute at all.
const noInline = (v) => parts(v).every(b => !b.hasAttribute('style'));
const coloured = (v) => {
  assert.ok(noInline(v), 'no switch part carries an inline style attribute');
  return parts(v).filter(b => b.classList.contains('on')).map(b => b.textContent);
};
const hasNoColour = (b) => !b.classList.contains('on') && !b.hasAttribute('style');

test('R11: the switch is drawn, Single is marked, and it says what each part means', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    assert.ok(switchEl(v), 'a switch for the mode option');
    assert.deepEqual(parts(v).map(b => b.textContent), ['Team', 'Single'], 'Team is drawn first, Single second (T2e, mock-up v2)');
    assert.deepEqual(marked(v), ['Single'], 'R11 opens on single');
    assert.deepEqual(coloured(v), ['Single'], 'the part in use carries the accent colours and bold');
    assert.ok(hasNoColour(part(v, 'Team')), 'the part not in use carries none of the three');
    assert.equal(switchEl(v).title, MODE_TITLE);
  } finally { v.dispose(); }
});

test('D22: the switch title as drawn says Single hires only reviewers and the release manager on the release word', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    const title = switchEl(v).title;
    assert.ok(title.includes('hires only reviewers'), 'the title says Single hires only reviewers');
    assert.ok(title.includes('the release manager'), 'the title names the release manager');
    assert.ok(title.includes('release word'), 'the title says the release word');
    assert.ok(!title.includes('hires nobody'), 'the title no longer says Single hires nobody');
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
    assert.deepEqual(coloured(v), ['Team'], 'the accent colours move to Team once the agent answers');
    await v.click(part(v, 'Single'));
    assert.deepEqual(changes(v), [['mode', 'team'], ['mode', 'single']]);
    await v.settle(() => marked(v).join() === 'Single');
    assert.deepEqual(marked(v), ['Single']);
    assert.deepEqual(coloured(v), ['Single'], 'pressing Single moves the colours back');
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
    assert.deepEqual(coloured(v), ['Single'], 'the colours stay on Single on the press: the agent has not answered');
    await v.settle(() => marked(v).join() === 'Team');
    assert.deepEqual(changes(v), [['mode', 'team']], 'the change was sent, once');
    assert.deepEqual(marked(v), ['Team'], 'the mark moves once the agent answers');
    assert.deepEqual(coloured(v), ['Team'], 'the colours move once the agent answers');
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

test('the part in use takes the same two variables as the Send button', async () => {
  const send = CHAT_CSS.match(/\.send-stop-btn\.send\s*\{([^}]*)\}/);
  assert.ok(send, 'the Send button has a rule in the stylesheet');
  assert.ok(/background:\s*var\(--jc-accent\)/.test(send[1]), 'Send takes var(--jc-accent) as its background');
  assert.ok(/color:\s*var\(--jc-on-accent\)/.test(send[1]), 'Send takes var(--jc-on-accent) as its colour');
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    assert.deepEqual(coloured(v), ['Single'], 'the part in use names exactly those two variables in its inline style');
  } finally { v.dispose(); }
});

test('the stylesheet holds the switch\'s rule and no longer holds the autonomy button\'s', () => {
  assert.ok(!CHAT_CSS.includes('.autonomy-btn'), 'the autonomy button rule is still there');
  assert.ok(CHAT_CSS.includes('.switch-part.on'), 'the marked part of the switch has no rule');
});

test('the .switch-part.on rule names the accent background, the on-accent colour and bold', () => {
  const rule = CHAT_CSS.match(/\.switch-part\.on\s*\{([^}]*)\}/);
  assert.ok(rule, 'the stylesheet has a .switch-part.on rule');
  assert.ok(/background:\s*var\(--jc-accent\)/.test(rule[1]), 'the rule takes var(--jc-accent) as its background');
  assert.ok(/color:\s*var\(--jc-on-accent\)/.test(rule[1]), 'the rule takes var(--jc-on-accent) as its colour');
  assert.ok(/font-weight:\s*bold/.test(rule[1]), 'the rule sets bold');
});

test('no switch part carries an inline style attribute, before and after a press', async () => {
  const v = await viewOn('R11');
  try {
    await v.connect();
    await v.settle();
    assert.ok(noInline(v), 'no part is drawn with an inline style at the start');
    await v.click(part(v, 'Team'));
    await v.settle(() => marked(v).join() === 'Team');
    assert.ok(noInline(v), 'no part is drawn with an inline style after the agent answers');
  } finally { v.dispose(); }
});
