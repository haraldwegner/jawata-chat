// 3.4a word mode (Gate B2b): the one popup of the chat input also lists the engine's word candidates, asked once per word at a space,
// narrowed by the letters typed, taken with Tab, closed with Esc, asked for with Ctrl+Space. The slash rule of the command list is kept.
// Helpers put text and the caret into the field the way a person's typing does, as slash-popup-token.test.mjs does.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

// the commands this test defines (the same as slash-popup-token.test.mjs)
const COMMANDS = [
  { name: 'refactor', description: 'Refactors the code', input: { hint: 'what to refactor' }, _meta: { 'jawata/group': 'command' } },
  { name: 'memo', description: 'Writes a note', _meta: { 'jawata/group': 'command' } },
  { name: 'plan', description: 'Plans the work', input: { hint: 'the goal' }, _meta: { 'jawata/group': 'seat' } },
  { name: 'reviewer', description: 'Reviews a change', _meta: { 'jawata/group': 'skill' } },
];

/** The chat connected, with the commands given (the way slash-popup-token.test.mjs does). */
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
const completes = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete' && !('typed' in t.message.params));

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

/** Types `word` letter by letter after `before` (the text already in the field), as a person does. */
async function typeLetters(v, before, word) {
  for (let i = 1; i <= word.length; i++) {
    await typeAt(v, before + word.slice(0, i), before.length + i);
  }
}

/** The core's answer to a word request: the completion message, posted as the core would post it. */
async function answer(v, before, candidates) {
  await act(async () => {
    v.port.post({ type: 'completion', before, candidates });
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

const WORDS = ['test', 'text', 'that', 'tent', 'tell'];

test('(1) typing a word letter by letter sends no word request; the blank after it sends exactly one, {before} with no prefix', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeLetters(v, '', 'fix');
    assert.equal(completes(v).length, 0, `letters sent ${completes(v).length} word request(s)`);
    await typeAt(v, 'fix ', 4);
    assert.equal(completes(v).length, 1, `the blank sent ${completes(v).length} word request(s), not one`);
    // 2026-12-29: every words request carries useList and useModel since commit 378af16a (28i W8, the ABC button); both on is the start state.
    assert.deepEqual(completes(v)[0].message.params, { before: 'fix ', useList: true, useModel: true }, 'the word request params are not {before: "fix ", useList, useModel} with no prefix');
  } finally { v.dispose(); }
});

test('(2) one request per word: typing letters after the answer sends no further request, and the rows narrow by the letters typed', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeLetters(v, '', 'fix');
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeLetters(v, 'fix ', 'te');
    assert.equal(completes(v).length, 1, `typing letters sent ${completes(v).length - 1} more word request(s)`);
    assert.deepEqual(listed(v), ['test', 'text', 'tent'], `the rows for "te" are ${listed(v)}`);
    await typeAt(v, 'fix tes', 7);
    assert.deepEqual(listed(v), ['test'], `the rows for "tes" are ${listed(v)}`);
  } finally { v.dispose(); }
});

test('(3) the popup is the one popup: word rows have no group heading and no command kind', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeLetters(v, 'fix ', 'te');
    assert.ok(popupOpen(v), 'the word rows do not open the popup');
    assert.ok(v.$$('.slash-popup.open .slash-popup-item .cmd-name').length > 0, 'the open popup holds no word rows');
    assert.equal(v.$$('.slash-popup-group').length, 0, 'a word row shows a group heading');
    assert.equal(v.$$('.cmd-kind').length, 0, 'a word row shows a command kind');
  } finally { v.dispose(); }
});

test('(4) Down and Up move the marked row; Tab takes the marked row, leaves the caret after the blank, sends no prompt and asks for the next word', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeLetters(v, 'fix ', 'te');
    const marked = () => v.$('.slash-popup-item.active .cmd-name')?.textContent;
    assert.equal(marked(), 'test', 'the first row is not marked when the popup opens');
    await v.key('ArrowDown');
    assert.equal(marked(), 'text', 'Down did not move the mark to the second row');
    await v.key('ArrowUp');
    assert.equal(marked(), 'test', 'Up did not move the mark back to the first row');
    await v.key('ArrowDown');
    assert.equal(marked(), 'text', 'the second Down did not mark the second row');
    await v.key('Tab');
    assert.equal(field(v).value, 'fix text ', `Tab made the field read "${field(v).value}"`);
    assert.equal(field(v).selectionStart, 9, 'the caret is not after the blank');
    assert.equal(prompts(v).length, 0, 'Tab sent a prompt');
    assert.equal(completes(v).length, 2, `Tab sent ${completes(v).length - 1} word request(s), not one`);
    assert.deepEqual(completes(v)[1].message.params, { before: 'fix text ', useList: true, useModel: true }, 'the next-word request params are not {before: "fix text ", useList, useModel}');
  } finally { v.dispose(); }
});

test('(5) Esc closes the popup and leaves the field text as it is; a letter typed afterwards leaves it closed', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeLetters(v, 'fix ', 'te');
    assert.ok(popupOpen(v), 'the popup is not open before Esc');
    await v.key('Escape');
    assert.ok(!popupOpen(v), 'Esc did not close the popup');
    assert.equal(field(v).value, 'fix te', `Esc changed the field to "${field(v).value}"`);
    await typeAt(v, 'fix tex', 7);
    assert.ok(!popupOpen(v), 'a letter typed after Esc reopened the popup');
  } finally { v.dispose(); }
});

test('(6) Ctrl+Space with a prefix sends one request with {before, prefix} and opens the popup once answered; with no prefix it sends {before} only', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeLetters(v, '', 'fix ');
    await typeAt(v, 'fix te', 6);
    assert.equal(completes(v).length, 1, 'typing "fix te" sent a request before Ctrl+Space');
    await v.key(' ', { ctrlKey: true });
    assert.equal(completes(v).length, 2, `Ctrl+Space sent ${completes(v).length - 1} request(s), not one`);
    assert.deepEqual(completes(v)[1].message.params, { before: 'fix ', prefix: 'te', useList: true, useModel: true }, 'the Ctrl+Space request params are not {before: "fix ", prefix: "te", useList, useModel}');
    await answer(v, 'fix ', WORDS);
    assert.ok(popupOpen(v), 'the popup did not open once the answer came');
  } finally { v.dispose(); }
});

test('(6b) Ctrl+Space with nothing typed after the blank sends {before} without a prefix key', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    assert.equal(completes(v).length, 1, 'the blank did not send its one request');
    await v.key(' ', { ctrlKey: true });
    assert.equal(completes(v).length, 2, `Ctrl+Space sent ${completes(v).length - 1} request(s), not one`);
    assert.deepEqual(completes(v)[1].message.params, { before: 'fix ', useList: true, useModel: true }, 'the Ctrl+Space request params carry a prefix or are wrong');
  } finally { v.dispose(); }
});

test('(7) Enter with the popup open sends the field as typed and takes no candidate', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeLetters(v, 'fix ', 'te');
    assert.ok(popupOpen(v), 'the popup is not open before Enter');
    await enterSendsOnePrompt(v, 'fix te');
  } finally { v.dispose(); }
});

test('(8) a digit is typed as a digit: the keydown is not default-prevented and takes no row; the digit lands in the field', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeLetters(v, 'fix ', 'te');
    assert.equal(listed(v).length, 3, `the popup does not hold three rows: ${listed(v)}`);
    const event = new globalThis.window.KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true });
    await act(async () => { field(v).dispatchEvent(event); });
    assert.equal(event.defaultPrevented, false, 'the digit keydown was default-prevented');
    assert.equal(field(v).value, 'fix te', 'the digit keydown changed the field');
    await typeAt(v, 'fix te2', 7);
    assert.equal(field(v).value, 'fix te2', `the digit did not land as a digit: "${field(v).value}"`);
  } finally { v.dispose(); }
});

test('(9) the slash rule: "/" at the start of a word after a blank gives the command list, and a "/" inside a word gives neither list', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    const before = completes(v).length;
    await typeAt(v, 'fix /', 5);
    const names = listed(v);
    assert.equal(names.length, COMMANDS.length, `the list after "fix /" is ${names}, not the command list`);
    assert.ok(names.every(n => n.startsWith('/')), `the list after "fix /" holds word candidates: ${names}`);
    assert.equal(completes(v).length, before, 'the "/" sent a word request');
    await typeAt(v, 'fix see/ref', 11);
    assert.ok(!popupOpen(v), `"fix see/ref" opened the popup with rows ${listed(v)}`);
  } finally { v.dispose(); }
});

test('(10) an answer for another place is not shown: after the field moves to "other te" the popup stays closed', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix ', 4);
    await answer(v, 'fix ', WORDS);
    await typeAt(v, 'other te', 8);
    assert.ok(!popupOpen(v), `the answer for "fix " is shown at "other te": ${listed(v)}`);
  } finally { v.dispose(); }
});
