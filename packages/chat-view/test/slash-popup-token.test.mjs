// 28i W7 (plan section 7): the "/" popup is keyed on the token under the caret, not on the whole field. R7: a slash word counts only as the
// first character of the message or after a blank. R8: the popup opens when a "/" starts the message or follows a blank, also with text before.
// R19: each row shows its kind (command, seat, skill). Helpers put text and the caret into the field the way a person's typing does.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

// the commands this test defines: refactor takes input, memo does not, zz is a name no command starts, mem narrows to memo
const COMMANDS = [
  { name: 'refactor', description: 'Refactors the code', input: { hint: 'what to refactor' }, _meta: { 'jawata/group': 'command' } },
  { name: 'memo', description: 'Writes a note', _meta: { 'jawata/group': 'command' } },
  { name: 'plan', description: 'Plans the work', input: { hint: 'the goal' }, _meta: { 'jawata/group': 'seat' } },
  { name: 'reviewer', description: 'Reviews a change', _meta: { 'jawata/group': 'skill' } },
];

/** The chat connected, with the commands given (the way slash-keeps-text.test.mjs does). */
async function ready(v, list = COMMANDS) {
  await v.connect();
  await v.settle(() => !field(v).disabled);
  await act(async () => {
    v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update: { sessionUpdate: 'available_commands_update', availableCommands: list } });
  });
  await v.settle(() => field(v).placeholder.includes('/'));
}

const field = (v) => v.$('textarea');
const popupOpen = (v) => v.$('.slash-popup').classList.contains('open');
const listed = (v) => v.$$('.slash-popup-item .cmd-name').map(e => e.textContent);
const prompts = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === 'session/prompt');

/** Puts `value` in the field with the caret at `caret`, as a person's typing does: the native setter, the caret, then an input event. */
async function typeAt(v, value, caret) {
  const el = field(v);
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.setSelectionRange(caret, caret);
    el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true }));
  });
  await v.settle(() => true);
}

/** Sends what is in the field with Enter, and checks that it went as one prompt with exactly that text. */
async function enterSendsOnePrompt(v, text) {
  await v.key('Enter');
  await v.settle(() => prompts(v).length > 0);
  assert.equal(prompts(v).length, 1, 'Enter did not send one prompt');
  const sent = prompts(v)[0].message.params.prompt;
  assert.equal(sent.length, 1, 'the prompt has more than one block');
  assert.equal(sent[0].text, text, 'the prompt is not exactly the field\'s text');
}

test('a "/" after a blank with text before it opens the list unfiltered, and "fix this /ref" lists only /refactor (R8)', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix this /', 10);
    assert.ok(popupOpen(v), 'a "/" after a blank with text before it does not open the list');
    assert.equal(listed(v).length, COMMANDS.length, `the list is not unfiltered: ${listed(v)}`);
    await typeAt(v, 'fix this /ref', 12);
    assert.deepEqual(listed(v), ['/refactor'], `the list for "fix this /ref" is ${listed(v)}`);
  } finally { v.dispose(); }
});

test('"skill/seat/command" and "see /home/x" open no list, and Enter sends the field as typed (R7)', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'skill/seat/command', 18);
    assert.ok(!popupOpen(v), 'a slash inside a word opened the list');
    await enterSendsOnePrompt(v, 'skill/seat/command');
  } finally { v.dispose(); }
  const w = await viewOn('R1');
  try {
    await ready(w);
    await typeAt(w, 'see /home/x', 11);
    assert.ok(!popupOpen(w), 'a path opened the list');
    await enterSendsOnePrompt(w, 'see /home/x');
  } finally { w.dispose(); }
});

test('a caret inside "fix /ref now" after "/ref" lists only /refactor; Tab makes the field "fix /refactor now" with the command\'s hint', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix /ref now', 8);
    assert.deepEqual(listed(v), ['/refactor'], `the list at the caret is ${listed(v)}`);
    await v.key('Tab');
    assert.equal(field(v).value, 'fix /refactor now', `the field after Tab is "${field(v).value}"`);
    assert.equal(field(v).placeholder, 'what to refactor', 'the placeholder is not the command\'s input hint');
    assert.equal(prompts(v).length, 0, 'Tab sent a prompt');
  } finally { v.dispose(); }
});

test('"go /mem now" with the caret after "/mem" picks memo by a click and by Tab: "go /memo now", nothing sent', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'go /mem now', 7);
    await v.click(v.$$('.slash-popup-item').find(e => e.querySelector('.cmd-name').textContent === '/memo'));
    assert.equal(field(v).value, 'go /memo now', `the click left "${field(v).value}"`);
    assert.equal(prompts(v).length, 0, 'the click sent a prompt');
  } finally { v.dispose(); }
  const w = await viewOn('R1');
  try {
    await ready(w);
    await typeAt(w, 'go /mem now', 7);
    await w.key('Tab');
    assert.equal(field(w).value, 'go /memo now', `the Tab left "${field(w).value}"`);
    assert.equal(prompts(w).length, 0, 'Tab sent a prompt');
  } finally { w.dispose(); }
});

test('"fix this /ref" picking refactor gives "fix this /refactor " with the hint set (a command with input at the end adds one blank)', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix this /ref', 13);
    await v.key('Tab');
    assert.equal(field(v).value, 'fix this /refactor ', `the field after the pick is "${field(v).value}"`);
    assert.equal(field(v).placeholder, 'what to refactor', 'the hint is not set');
  } finally { v.dispose(); }
});

test('a token that starts no command ("fix /zz") opens no list and sends nothing until Enter', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix /zz', 7);
    assert.ok(!popupOpen(v), 'a token no command starts opened a list');
    assert.equal(prompts(v).length, 0, 'typing sent a prompt');
  } finally { v.dispose(); }
});

test('Up and Down move the active row, Esc closes the list and leaves the text, Enter with the list closed sends "fix /nope"', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix /', 5);
    const active = () => v.$$('.slash-popup-item.active').map(e => e.querySelector('.cmd-name').textContent);
    const first = active();
    await v.key('ArrowDown');
    assert.notDeepEqual(active(), first, 'Down did not move the active row');
    await v.key('ArrowUp');
    assert.deepEqual(active(), first, 'Up did not move back');
    await v.key('Escape');
    assert.ok(!popupOpen(v), 'Esc did not close the list');
    assert.equal(field(v).value, 'fix /', 'Esc changed the text');
  } finally { v.dispose(); }
  const w = await viewOn('R1');
  try {
    await ready(w);
    await typeAt(w, 'fix /nope', 9);
    await enterSendsOnePrompt(w, 'fix /nope');
  } finally { w.dispose(); }
});

test('each popup row shows its kind: a span cmd-kind with the engine\'s group word (command, seat, skill)', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, '/', 1);
    const kinds = v.$$('.slash-popup-item').map(row => {
      const span = row.querySelector('.cmd-kind');
      return span ? span.textContent : null;
    });
    assert.deepEqual(kinds, ['command', 'command', 'seat', 'skill'], `the kinds shown are ${JSON.stringify(kinds)}`);
  } finally { v.dispose(); }
});

test('the list shows its headings Commands, Seats, Skills in that order, each row under its heading', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, '/', 1);
    const headings = v.$$('.slash-popup-group').map(e => e.textContent);
    assert.deepEqual(headings, ['Commands', 'Seats', 'Skills'], `the headings are ${JSON.stringify(headings)}`);
  } finally { v.dispose(); }
});

test('a command whose group is none of command, seat, skill is listed under Other with its own group word as its label: the chat adds and removes nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v, [...COMMANDS, { name: 'compact', description: 'Compacts', _meta: { 'jawata/group': 'widget' } }]);
    await typeAt(v, '/', 1);
    const headings = v.$$('.slash-popup-group').map(e => e.textContent);
    assert.ok(headings.includes('Other'), `the headings are ${JSON.stringify(headings)}`);
    assert.ok(listed(v).includes('/compact'), `the list is ${listed(v)}`);
    const kinds = v.$$('.slash-popup-item').map(row => row.querySelector('.cmd-kind')?.textContent ?? null);
    assert.equal(kinds[kinds.length - 1], 'widget', `the label of the widget row is ${kinds[kinds.length - 1]}`);
  } finally { v.dispose(); }
});

test('after "fix this /ref" is picked to "fix this /refactor ", a visible hint element shows exactly "what to refactor"', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix this /ref', 13);
    await v.key('Tab');
    assert.equal(field(v).value, 'fix this /refactor ', `the field after the pick is "${field(v).value}"`);
    assert.equal(v.$('.cmd-hint')?.textContent, 'what to refactor', `the visible hint is ${v.$('.cmd-hint') ? `"${v.$('.cmd-hint').textContent}"` : 'missing'}`);
  } finally { v.dispose(); }
});

test('typing more text behind "/refactor" after the pick removes the visible hint element', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix this /ref', 13);
    await v.key('Tab');
    await typeAt(v, 'fix this /refactor the parser', 29);
    assert.equal(v.$('.cmd-hint'), null, `the hint still shows after more text: "${v.$('.cmd-hint')?.textContent}"`);
  } finally { v.dispose(); }
});

test('a word without a hint ("/memo") shows no hint element, and the list offers /memo before the blank is typed', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix /memo', 9);
    assert.ok(listed(v).includes('/memo'), `the guard failed: the list at "fix /memo" is ${listed(v)}`);
    await typeAt(v, 'fix /memo ', 10);
    assert.equal(v.$('.cmd-hint'), null, `a word without a hint shows "${v.$('.cmd-hint')?.textContent}"`);
  } finally { v.dispose(); }
});
